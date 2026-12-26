#!/usr/bin/env python3
"""Valley X ops — fail-closed checks shared by the shell scripts. Standard library only; run with `python3 -I`.

Every check REFUSES what it cannot understand. Messages never repeat a URL, password, key or token.

  vxguard.py cli -- <supabase args…>      exit 0 = may run, 3 = refuse (reason on stderr)          [supabase-safe.sh]
  vxguard.py db-url   < url               prints password, then the URL without it                    [backup.sh]
  vxguard.py staging-url < url            same, only for an allowlisted staging host / project        [db-tests.sh]
  vxguard.py sql-check <in.sql> <out.sql> exit 0 = safe to run (out = file without its BEGIN/ROLLBACK)  [db-tests.sh]
  vxguard.py verdict <sentinel> < output  prints pass | fail                                           [db-tests.sh]
  vxguard.py outside-git <path> <repo>    exit 0 = not inside any git work tree or .git directory       [backup, restore]

The production ref is fixed in this file (never read from the environment). Environment: VX_STAGING_REF (staging project ref, required for staging-url),
VX_STAGING_DB_HOSTS (optional extra "host:port" entries allowed for staging, e.g. a local test database).
"""
import os
import re
import sys
import urllib.parse as up

REFUSE = 3
PROD = "xdirzjppdtluoovzhnul"   # fixed on purpose: never taken from the environment
REF_RE = re.compile(r"^[a-z0-9]{20}$")


def refuse(msg):
    sys.stderr.write("STOP: " + msg + "\n")
    sys.exit(REFUSE)


def decoded(s):
    """Lower-case and percent-decode repeatedly (double encoding included) until stable."""
    s = str(s)
    for _ in range(6):
        t = up.unquote(s)
        if t == s:
            break
        s = t
    return s.lower()


def names_prod(s):
    return bool(PROD) and PROD in decoded(s)


# ---------------------------------------------------------------------------------------------------------------
# connection strings
# ---------------------------------------------------------------------------------------------------------------
ALLOWED_QUERY = {"sslmode", "connect_timeout", "application_name"}
SAFE_VALUE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
HOST_RE = re.compile(r"^[A-Za-z0-9.-]{1,253}$")


def parse_url(raw):
    """Strict postgresql:// URL parser. Returns dict(user, password, host, port, db, query) or refuses.
    Refuses key=value strings, percent-encoding or commas in the host, several hosts, IPv6 literals, unknown
    query keys (host / hostaddr / port / service / options / password …), fragments and malformed user info."""
    if not isinstance(raw, str):
        refuse("connection string missing")
    raw = raw.strip()
    if not raw or any(c.isspace() or ord(c) < 32 for c in raw):
        refuse("connection string is empty or contains spaces / control characters")
    m = re.match(r"^(postgres|postgresql)://([^/?#]*)/([^?#]*)(\?[^#]*)?$", raw, re.I)
    if not m:
        refuse("not a postgresql://user:password@host:port/database URL (key=value strings are refused)")
    netloc, db, query = m.group(2), m.group(3), (m.group(4) or "")[1:]
    if "@" not in netloc:
        refuse("the URL has no user (or its password contains an unencoded / ? or #) — percent-encode the password")
    userinfo, _, hostport = netloc.rpartition("@")
    user_enc, sep, pw_enc = userinfo.partition(":")
    user = up.unquote(user_enc)
    if not re.match(r"^[A-Za-z0-9_.-]{1,128}$", user):
        refuse("the URL's user name has unexpected characters")
    if "@" in pw_enc:
        refuse("the password contains an unencoded @ — percent-encode it")
    password = up.unquote(pw_enc) if sep else ""
    if any(c in hostport for c in ",%[]") or hostport.count(":") > 1:
        refuse("the host part has several hosts, percent-encoding or an IPv6 literal")
    host, _, port = hostport.partition(":")
    host = host.lower()
    if not HOST_RE.match(host or "-") or not host:
        refuse("the URL's host is missing or malformed")
    port = port or "5432"
    if not port.isdigit() or not 0 < int(port) < 65536:
        refuse("the URL's port is not a number")
    if not re.match(r"^[A-Za-z0-9_-]{1,63}$", db):
        refuse("the URL's database name is missing or has unexpected characters")
    q = []
    if query:
        for part in query.split("&"):
            k, eq, v = part.partition("=")
            k, v = up.unquote(k).lower(), up.unquote(v)
            if k not in ALLOWED_QUERY or not eq or not SAFE_VALUE.match(v):
                refuse("the URL carries a query option other than sslmode / connect_timeout / application_name")
            q.append((k, v))
    return {"user": user, "password": password, "host": host, "port": port, "db": db, "query": q}


def build_url(p):
    url = "postgresql://%s@%s:%s/%s" % (up.quote(p["user"], safe=""), p["host"], p["port"], p["db"])
    if p["query"]:
        url += "?" + up.urlencode(p["query"])
    return url


def ref_of(p):
    """Supabase project ref named by a parsed URL, or None when the host is not a recognisable Supabase host."""
    m = re.match(r"^db\.([a-z0-9]{20})\.supabase\.co$", p["host"])
    if m and p["user"] == "postgres":
        return m.group(1)
    if re.match(r"^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$", p["host"]):
        m = re.match(r"^postgres\.([a-z0-9]{20})$", p["user"])
        if m:
            return m.group(1)
    return None


def cmd_db_url():
    p = parse_url(sys.stdin.read())
    sys.stdout.write(p["password"] + "\n" + build_url(p) + "\n")


def cmd_staging_url():
    p = parse_url(sys.stdin.read())
    if names_prod(p["host"]) or names_prod(p["user"]) or names_prod(p["db"]):
        refuse("the staging connection names the PRODUCTION project")
    ref = os.environ.get("VX_STAGING_REF", "").strip().lower()
    hosts = {h.strip().lower() for h in os.environ.get("VX_STAGING_DB_HOSTS", "").split(",") if h.strip()}
    ok = False
    if ref:
        if not REF_RE.match(ref) or ref == PROD:
            refuse("VX_STAGING_REF is not a valid non-production project ref")
        ok = ref_of(p) == ref
        if ok:                                   # hosted staging: encrypted connections only
            q = dict(p["query"])
            if q.get("sslmode", "require") not in ("require", "verify-ca", "verify-full"):
                refuse("the staging connection must use sslmode=require (or verify-ca / verify-full)")
            q["sslmode"] = q.get("sslmode", "require")
            p["query"] = sorted(q.items())
    if not ok and ("%s:%s" % (p["host"], p["port"])) in hosts:
        ok = True
    if not ok:
        refuse("the staging connection is not the allowlisted staging project (VX_STAGING_REF) or a listed host")
    sys.stdout.write(p["password"] + "\n" + build_url(p) + "\n")


# ---------------------------------------------------------------------------------------------------------------
# Supabase CLI target
# ---------------------------------------------------------------------------------------------------------------
VALUE_FLAGS = {"--workdir", "--profile", "--project-ref", "--db-url", "--stack", "--output", "-o", "--jobs", "-j",
               "--file", "-f", "--schema", "-s", "--password", "-p", "--dns-resolver", "--network-id",
               "--cache-control", "--content-type", "--role", "--level", "--query", "--format", "--env-file",
               "--exclude", "-x", "--output-dir"}
BOOL_FLAGS = {"--local", "--linked", "--debug", "--experimental", "--yes", "--use-api", "--use-docker", "--dry-run",
              "--include-all", "--data-only", "--role-only", "--use-copy", "--recursive", "-r", "--keep-comments",
              "--create-ticket", "--help", "-h", "--version", "-v", "--legacy-bundle"}
LOCAL_ONLY = {("start",), ("stop",), ("status",), ("init",), ("migration", "new"), ("login",), ("logout",),
              ("help",), ("completion",), ("projects", "list"), ("orgs", "list")}
READ_ONLY = {("db", "dump"), ("migration", "list"), ("functions", "list"), ("functions", "download"),
             ("secrets", "list"), ("storage", "ls")}
TRUE, FALSE = {"", "true", "1", "t", "yes"}, {"false", "0", "f", "no"}
TARGET_ENV = ("SUPABASE_", "PG", "DATABASE_URL", "POSTGRES")


def linked_refs(start):
    """Every project ref in a supabase/.temp/project-ref on the way up from `start` (symlinks resolved): the CLI
    picks its project root by its own rules (supabase/config.toml), so a production link ANYWHERE up the tree counts."""
    found, d = set(), os.path.realpath(start)
    while True:
        f = os.path.join(d, "supabase", ".temp", "project-ref")
        if os.path.lexists(f):
            try:
                with open(f, encoding="utf-8", errors="replace") as fh:
                    found.add(fh.read().strip().lower() or "?")
            except OSError:
                found.add("?")
        parent = os.path.dirname(d)
        if parent == d:
            return found
        d = parent


def url_target(raw):
    """('local'|'ref'|'unknown', ref) for a --db-url / --remote value."""
    if names_prod(raw):
        return ("prod", PROD)
    try:
        p = parse_url_quiet(raw)
    except ValueError:
        return ("unknown", None)
    if p["host"] in ("127.0.0.1", "localhost"):
        return ("local", None)
    r = ref_of(p)
    return ("ref", r) if r else ("unknown", None)


def parse_url_quiet(raw):
    try:
        return parse_url(raw)
    except SystemExit:
        raise ValueError("bad url")


def cmd_cli(args, script_repo):
    pos, urls, refs, workdir, unknown_flags = [], [], [], None, []
    local, linked, remote_flag = None, False, False
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":                     # end of flags (as the CLI reads it): the rest are positional words
            pos.extend(args[i + 1:])
            break
        name, eq, val = a.partition("=") if a.startswith("--") else (a, "", "")
        if a.startswith("-") and len(a) > 1:
            if name in VALUE_FLAGS:
                if not eq:
                    i += 1
                    if i >= len(args):
                        refuse("flag %s has no value" % name)
                    val = args[i]
                if name == "--db-url":
                    urls.append(val)
                elif name == "--project-ref":
                    refs.append(val)
                elif name == "--workdir":
                    workdir = val
            elif name == "--remote":
                remote_flag = True
                if eq:
                    urls.append(val)
                elif i + 1 < len(args) and "://" in args[i + 1]:
                    i += 1
                    urls.append(args[i])
            elif name in ("--local", "--linked"):
                v = val.lower()
                if v in TRUE:
                    flag = True
                elif v in FALSE:
                    flag = False
                else:
                    refuse("cannot read %s=%s" % (name, val))
                if name == "--local":
                    local = flag
                else:
                    linked = linked or flag
            elif name in BOOL_FLAGS:
                pass
            else:
                # the CLI's parser may take the next word as this flag's value and so run a different command
                # than the one read here: against production / an unidentified target such a call is refused
                unknown_flags.append(name)
        else:
            pos.append(a)
        i += 1

    if unknown_flags:
        # the CLI's parser may take the next word as this flag's value: then --local / --db-url / the command words
        # read here are not what the CLI reads, so no target decision can be trusted — refused whatever the target
        refuse("flag(s) %s not known to the guard — refused (the guard cannot tell what the CLI will read after them)"
               % ", ".join(sorted(set(unknown_flags))))
    reasons = []
    if any(names_prod(a) for a in args):
        reasons.append("an argument names the production project")
    # environment variables can only ADD a production reason; they never count as an explicit target
    for k, v in os.environ.items():
        if k.startswith(TARGET_ENV) and names_prod(v):
            reasons.append("environment variable %s names the production project" % k)
    workdir = workdir or os.environ.get("SUPABASE_WORKDIR") or os.getcwd()
    links = linked_refs(workdir) | linked_refs(os.getcwd()) | linked_refs(script_repo)

    explicit = bool(urls or refs or remote_flag)
    if links & {PROD, "?"} and (linked or not (explicit or local)):
        reasons.append("the linked project (supabase/.temp/project-ref) is production or unreadable")

    if reasons:
        target = "prod"
    elif local and not (explicit or linked):
        target = "local"
    else:
        kinds = [url_target(u) for u in urls]
        ids = [r for _, r in kinds if r] + [decoded(r) for r in refs]
        if linked or not explicit:
            ids += [r for r in links]
        if (any(k == "unknown" for k, _ in kinds) or any(not REF_RE.match(r) for r in ids)
                or (linked and not links)):
            target = "unknown"
        elif not kinds and not ids:
            target = "none"            # no project found: the CLI may still ask which project to use
        elif all(r != PROD for r in ids):
            target = "nonprod" if ids else "local"
        else:
            target = "prod"

    if target in ("local", "nonprod"):
        return 0
    words = tuple(pos[:2])
    if not pos:
        return 0                                           # supabase --version / --help
    if target == "none" and (tuple(pos[:1]) in LOCAL_ONLY or words in LOCAL_ONLY):
        return 0
    if words in READ_ONLY or (pos[0] == "inspect" and len(pos) >= 2 and pos[1] in ("db", "report")):
        return 0
    if words == ("storage", "cp"):
        n_ss = sum(1 for a in args if "ss://" in decoded(a))
        if len(pos) >= 3 and pos[2].lower().startswith("ss://") and n_ss == 1:
            return 0
    why = "; ".join(reasons) or "the target could not be identified as local or a non-production project"
    refuse("'supabase %s …' refused: %s. Only read-only commands run against production or an unidentified "
           "target — see AGENTS.md «Production database»." % (" ".join(words), why))


# ---------------------------------------------------------------------------------------------------------------
# SQL test files
# ---------------------------------------------------------------------------------------------------------------
IDENT = re.compile(r"[A-Za-z0-9_$\u0080-\U0010ffff]")          # psql ident_cont: non-ASCII counts as a letter
DOLLAR_TAG = re.compile(r"\$([A-Za-z_\u0080-\U0010ffff][A-Za-z0-9_\u0080-\U0010ffff]*)?\$")  # psql dolq_start / dolq_cont
TX_WORDS = re.compile(r"^(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction|"
                      r"call|copy|load|alter\s+system|set\s+session\s+authorization|checkpoint|vacuum|listen)\b")
BANNED_ANYWHERE = re.compile(r"\b(dblink\w*|pg_background\w*|lo_import|lo_export|pg_read_file|pg_read_binary_file|"
                             r"pg_ls_dir|pg_stat_file|pg_file_write|pg_reload_conf|pg_terminate_backend|"
                             r"pg_cancel_backend|pg_promote|standard_conforming_strings|backslash_quote|"
                             r"escape_string_warning|pg_execute_server_program|postgres_fdw|"
                             r"session_replication_role|client_encoding|client_min_messages|log_min_messages)\b|\bset\s+names\b|\b(to|from)\s+program\b|\bcreate\s+extension\b", re.I)


def skeleton(s):
    """Replace comments, strings, quoted identifiers and dollar-quoted bodies with spaces (same length).
    Refuses a backslash outside them (psql meta-command: \\c \\gexec \\! \\i \\set …) and anything unterminated."""
    out, i, n = list(s), 0, len(s)

    def blank(a, b):
        for k in range(a, b):
            if out[k] != "\n":
                out[k] = " "

    while i < n:
        c = s[i]
        prev = s[i - 1] if i else ""
        if c == "\\":
            refuse("line %d: backslash outside a string — psql meta-commands are not allowed" % (s.count("\n", 0, i) + 1))
        if s.startswith("--", i):
            j = s.find("\n", i)
            j = n if j < 0 else j
            blank(i, j); i = j
        elif s.startswith("/*", i):
            depth, j = 1, i + 2
            while j < n and depth:
                if s.startswith("/*", j):
                    depth += 1; j += 2
                elif s.startswith("*/", j):
                    depth -= 1; j += 2
                else:
                    j += 1
            if depth:
                refuse("unterminated /* comment */")
            blank(i, j); i = j
        elif c in "eE" and i + 1 < n and s[i + 1] == "'" and not IDENT.match(prev or " "):
            j = i + 2
            while True:
                if j >= n:
                    refuse("unterminated E'' string")
                if s[j] == "\\":
                    if j > 0 and ord(s[j - 1]) > 127:
                        # in some client encodings (e.g. SJIS) the byte before a backslash can swallow it, so the
                        # server would end the string here: refused whatever the encoding is set to at run time
                        refuse("line %d: backslash right after a non-ASCII character inside an E'' string"
                               % (s.count("\n", 0, j) + 1))
                    j += 2; continue
                if s[j] == "'":
                    if j + 1 < n and s[j + 1] == "'":
                        j += 2; continue
                    break
                j += 1
            blank(i, j + 1); i = j + 1
        elif c == "'":
            j = i + 1
            while True:
                if j >= n:
                    refuse("unterminated string")
                if s[j] == "\\":
                    # a backslash in a plain '' string is read differently when standard_conforming_strings is off,
                    # which a file can switch at run time: refused, so psql and this check always agree
                    refuse("line %d: backslash inside a plain '' string — use E'' or $$ quoting"
                           % (s.count("\n", 0, j) + 1))
                if s[j] == "'":
                    if j + 1 < n and s[j + 1] == "'":
                        j += 2; continue
                    break
                j += 1
            blank(i, j + 1); i = j + 1
        elif c == '"':
            j = i + 1
            while True:
                if j >= n:
                    refuse('unterminated "identifier"')
                if s[j] == '"':
                    if j + 1 < n and s[j + 1] == '"':
                        j += 2; continue
                    break
                j += 1
            blank(i, j + 1); i = j + 1
        elif c == "$" and IDENT.match(prev or " "):
            # psql may start a dollar quote here (after a number) or read it as part of a name (after a letter);
            # rather than guess, refuse: no test needs a $ glued to a name or number
            refuse("line %d: '$' directly after a letter, digit or '_' — not allowed (ambiguous quoting)"
                   % (s.count("\n", 0, i) + 1))
        elif c == "$":
            m = DOLLAR_TAG.match(s, i)
            if m:
                tag = m.group(0)
                j = s.find(tag, i + len(tag))
                if j < 0:
                    refuse("unterminated %s…%s body" % (tag, tag))
                blank(i, j + len(tag)); i = j + len(tag)
            else:
                i += 1
        else:
            i += 1
    return "".join(out)


def cmd_sql_check(src, dst):
    s = open(src, encoding="utf-8").read()
    if "\x00" in s:
        refuse("NUL byte in the file")
    if BANNED_ANYWHERE.search(s):
        refuse("uses %s (cross-connection, file or server-control function) — not allowed in a rollback-only test"
               % BANNED_ANYWHERE.search(s).group(0))
    sk = skeleton(s)
    spans, start = [], 0
    for k, ch in enumerate(sk + ";"):
        if ch == ";":
            if sk[start:k].strip():
                spans.append((start, k))
            start = k + 1
    if not spans:
        refuse("the file has no statements")
    word = lambda sp: re.sub(r"\s+", " ", sk[sp[0]:sp[1]].strip().lower())
    OPEN = ("begin", "begin transaction", "begin work", "start transaction")
    CLOSE = ("rollback", "rollback work", "rollback transaction", "abort")
    # sections: the whole file, or a sequence of  BEGIN; …; ROLLBACK;  blocks with nothing outside them
    sections = []
    if word(spans[0]) in OPEN:
        cur = None
        for sp in spans:
            w = word(sp)
            if cur is None:
                if w not in OPEN:
                    refuse("a statement sits outside the file's BEGIN … ROLLBACK sections")
                cur = [sp]
            elif w in CLOSE:
                cur.append(sp); sections.append(cur); cur = None
            else:
                cur.append(sp)
        if cur is not None:
            refuse("the file opens a transaction but does not end it with ROLLBACK")
    else:
        sections.append([None] + spans + [None])
    for sec in sections:
        for sp in sec[1:-1]:
            w = word(sp)
            if TX_WORDS.match(w):
                refuse("top-level %r — transaction control, CALL, COPY and similar statements are not allowed"
                       % w.split(" ")[0])
    # Output: one statement per entry, NUL-separated. The runner gives each to psql as its own -c, which psql sends
    # to the server as it is — no meta-commands, no :variable substitution, no client-side lexing at all.
    for n, sec in enumerate(sections, 1):
        body = [sp for sp in sec[1:-1]]
        if not body:
            refuse("an empty BEGIN … ROLLBACK section")
        stmts = []
        for a2, b2 in body:
            st = s[a2:b2].strip()
            if st.startswith("\\"):
                refuse("a statement starts with a backslash (psql would run it as a meta-command)")
            if "\x00" in st:
                refuse("NUL byte in a statement")
            stmts.append(st)
        with open(dst if n == 1 else "%s.%d" % (dst, n), "w", encoding="utf-8") as fh:
            fh.write("\x00".join(stmts) + "\x00")
    print(len(sections))


PREFIX = re.compile(r"^(?:R|RESULTS?|[A-Z0-9][A-Z0-9 _]*RESULTS[^:\n]*):[ \t]?")
BAD_NOTE = re.compile(r"\bskip(ped|ping|s)?\b|\bFAIL|✗|\bfailed\b|no transaction in progress|"
                      r"there is already a transaction in progress", re.I)


def success_message(msg):
    """True only for a message that explicitly reports success, with nothing else in it:
       exactly R:ok   ·   <PREFIX>: lines that ALL start with PASS (at least one)   ·   <PREFIX>: tokens ALL n:ok."""
    m = PREFIX.match(msg)
    if not m:
        return False
    p = msg[m.end():]
    if re.search(r"FAIL|✗|\bfailed\b|\bfalse\b|\bskip", p, re.I):
        return False
    if re.fullmatch(r"ok\s*", p):
        return True
    lines = [l.strip() for l in p.split("\n") if l.strip()]
    if lines and all(l == "PASS" or l.startswith("PASS ") for l in lines):
        return True
    toks = p.split()
    return bool(toks) and all(re.fullmatch(r"[\w.-]+:ok", t) for t in toks)


def cmd_verdict(sentinel):
    """PASS only when: the runner's start line and its end line both appear and carry the SAME transaction id (a
    COMMIT anywhere — however it was hidden — ends that transaction, so the ids differ); no NOTICE / WARNING / INFO
    reports a skip, a FAIL or a broken transaction; and every ERROR the file raised is an explicit success report."""
    out = sys.stdin.read()
    start = re.search(r"(?m)^VX-TX-START (\d+)$", out)
    end = re.search(r"(?m)^" + re.escape(sentinel) + r" (\d+)$", out)
    if not start or not end or start.group(1) != end.group(1) or start.start() > end.start():
        print("fail")
        return
    head = r"^(?:psql:[^\n]*?:\d+: )?"
    stop = re.compile(head + r"(?:ERROR|WARNING|NOTICE|INFO|CONTEXT|DETAIL|HINT|LINE \d+|FATAL|PANIC):|^"
                      + re.escape(sentinel) + r" \d+$|^VX-TX-START \d+$")
    msgs, notes, cur = [], [], None
    for line in out.split("\n"):
        m = re.match(head + r"(ERROR|FATAL|PANIC|WARNING|NOTICE|INFO):\s*(.*)$", line)
        if m:
            cur = [m.group(2)]
            (msgs if m.group(1) in ("ERROR", "FATAL", "PANIC") else notes).append(cur)
            continue
        if cur is not None and not stop.match(line):
            cur.append(line); continue
        cur = None
    if any(BAD_NOTE.search("\n".join(x)) for x in notes):
        print("fail")
        return
    texts = ["\n".join(x).strip() for x in msgs]
    print("pass" if all(success_message(t) for t in texts) else "fail")


# ---------------------------------------------------------------------------------------------------------------
# backup destinations
# ---------------------------------------------------------------------------------------------------------------
def cmd_outside_git(path, repo):
    p = os.path.realpath(os.path.abspath(path))
    parts = p.split(os.sep)
    if ".git" in parts:
        refuse("%s is inside a .git directory" % path)
    d = p
    while True:
        if os.path.lexists(os.path.join(d, ".git")):
            refuse("%s is inside a git working tree (%s) — choose a folder outside any repository" % (path, d))
        if (os.path.isfile(os.path.join(d, "HEAD")) and os.path.isdir(os.path.join(d, "objects"))
                and os.path.isdir(os.path.join(d, "refs"))):
            refuse("%s is inside a git repository directory (%s)" % (path, d))
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    r = os.path.realpath(repo)
    if p == r or p.startswith(r + os.sep):
        refuse("%s is inside this repository" % path)


def main(argv):
    try:
        if len(argv) >= 2 and argv[1] == "cli" and argv[2:3] == ["--"]:
            return cmd_cli(argv[3:], os.environ.get("VX_SCRIPT_REPO", os.getcwd()))
        if argv[1:] == ["db-url"]:
            return cmd_db_url()
        if argv[1:] == ["staging-url"]:
            return cmd_staging_url()
        if len(argv) == 4 and argv[1] == "sql-check":
            return cmd_sql_check(argv[2], argv[3])
        if len(argv) == 3 and argv[1] == "verdict":
            return cmd_verdict(argv[2])
        if len(argv) == 4 and argv[1] == "outside-git":
            return cmd_outside_git(argv[2], argv[3])
        refuse("vxguard: unknown command")
    except SystemExit:
        raise
    except Exception as e:  # fail closed, and never print the input
        refuse("vxguard: could not check safely (%s)" % type(e).__name__)


if __name__ == "__main__":
    sys.exit(main(sys.argv) or 0)
