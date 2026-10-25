// Minimal Supabase client (auth + database + storage) using fetch only.
// The publishable key is safe in the browser: every table is protected by
// Row Level Security and all writes go through server-side functions.

export const SUPABASE_URL =
  (import.meta.env['VITE_SUPABASE_URL'] as string | undefined) ?? "https://xdirzjppdtluoovzhnul.supabase.co";
export const SUPABASE_KEY =
  (import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined) ??
  "sb_publishable_CEn_VeVD2AuZyYQRfv7mkw_ir2DKhnQ";

const STORAGE_KEY = "valleyx.session";

export type Session = {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
  user: { id: string; email?: string };
};

type Listener = (s: Session | null) => void;
const listeners = new Set<Listener>();
let current: Session | null = null;
let refreshing: Promise<Session | null> | null = null;

function isBrowser() {
  return typeof window !== "undefined";
}

function load(): Session | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function save(s: Session | null) {
  current = s;
  if (isBrowser()) {
    try {
      if (s) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable: session lives in memory only */
    }
  }
  listeners.forEach((l) => l(s));
}

export class ApiError extends Error {
  status: number;
  code: string | undefined;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function readError(res: Response): Promise<ApiError> {
  let msg = `Request failed (${res.status})`;
  let code: string | undefined;
  try {
    const body = await res.json();
    msg = body.message || body.msg || body.error_description || body.error || msg;
    code = body.code || body.error_code;
  } catch {
    /* non-JSON error */
  }
  if (res.status === 401 && /JWT/i.test(msg)) msg = "Your session has expired. Please sign in again.";
  return new ApiError(msg, res.status, code);
}

function toSession(body: {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
  user: { id: string; email?: string };
}): Session {
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: body.expires_at ?? Math.floor(Date.now() / 1000) + body.expires_in,
    user: { id: body.user.id, ...(body.user.email === undefined ? {} : { email: body.user.email }) },
  };
}

async function authPost(path: string, payload: unknown, token?: string) {
  return fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
}

export const auth = {
  init(): Session | null {
    current = load();
    return current;
  },
  session() {
    return current;
  },
  onChange(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  async signIn(email: string, password: string) {
    const res = await authPost("token?grant_type=password", { email, password });
    if (!res.ok) {
      const e = await readError(res);
      if (/invalid login/i.test(e.message)) e.message = "Email or password is incorrect.";
      if (/not confirmed/i.test(e.message)) e.message = "Confirm your email first, using the link we sent you.";
      throw e;
    }
    const s = toSession(await res.json());
    save(s);
    return s;
  },
  async signUp(email: string, password: string, fullName: string) {
    const res = await authPost("signup", { email, password, data: { full_name: fullName } });
    if (!res.ok) throw await readError(res);
    const body = await res.json();
    if (body.access_token) {
      save(toSession(body));
      return { needsConfirmation: false };
    }
    return { needsConfirmation: true };
  },
  async signOut() {
    const s = current;
    save(null);
    if (s) await authPost("logout", {}, s.access_token).catch(() => undefined);
  },
  async refresh(): Promise<Session | null> {
    if (!current) return null;
    if (refreshing) return refreshing;
    const token = current.refresh_token;
    refreshing = (async () => {
      const res = await authPost("token?grant_type=refresh_token", { refresh_token: token });
      if (!res.ok) {
        save(null);
        return null;
      }
      const s = toSession(await res.json());
      save(s);
      return s;
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  },
  async token(): Promise<string | null> {
    if (!current) return null;
    if (current.expires_at - 60 < Date.now() / 1000) {
      const s = await auth.refresh();
      return s?.access_token ?? null;
    }
    return current.access_token;
  },
};

async function headers(extra?: Record<string, string>): Promise<Record<string, string>> {
  const t = await auth.token();
  // New publishable keys (sb_publishable_…) are not JWTs, so they never go in Authorization.
  return {
    apikey: SUPABASE_KEY,
    ...(t ? { Authorization: `Bearer ${t}` } : {}),
    ...extra,
  };
}

/** GET rows from a table or view. `query` is a PostgREST query string, e.g. "select=*&order=name". */
export async function select<T = Record<string, unknown>>(table: string, query = "select=*"): Promise<T[]> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, { headers: await headers() });
  if (!res.ok) throw await readError(res);
  return res.json();
}

export async function selectOne<T = Record<string, unknown>>(table: string, query: string): Promise<T | null> {
  const rows = await select<T>(table, query);
  return rows[0] ?? null;
}

/** Call a database function. All business actions go through these. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: await headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(args),
  });
  if (!res.ok) throw await readError(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Plain update for the few tables users may change directly (notifications, own profile). */
export async function update(table: string, filter: string, values: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${filter}`, {
    method: "PATCH",
    headers: await headers({ "Content-Type": "application/json", Prefer: "return=minimal" }),
    body: JSON.stringify(values),
  });
  if (!res.ok) throw await readError(res);
}

export const storage = {
  async upload(folder: string, file: File): Promise<string> {
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${folder}/${Date.now()}-${safe}`;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/documents/${path}`, {
      method: "POST",
      headers: await headers({ "Content-Type": file.type || "application/octet-stream", "x-upsert": "false" }),
      body: file,
    });
    if (!res.ok) throw await readError(res);
    return path;
  },
  /** Public files (company logo). Returns the public URL. */
  async uploadPublic(file: File): Promise<string> {
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `logo/${Date.now()}-${safe}`;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/branding/${path}`, {
      method: "POST",
      headers: await headers({ "Content-Type": file.type || "application/octet-stream", "x-upsert": "false" }),
      body: file,
    });
    if (!res.ok) throw await readError(res);
    return `${SUPABASE_URL}/storage/v1/object/public/branding/${path}`;
  },
  async signedUrl(path: string): Promise<string> {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/documents/${path}`, {
      method: "POST",
      headers: await headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ expiresIn: 600 }),
    });
    if (!res.ok) throw await readError(res);
    const body = await res.json();
    return `${SUPABASE_URL}/storage/v1${body.signedURL}`;
  },
};

export function newKey() {
  if (isBrowser() && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
