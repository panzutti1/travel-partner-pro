<?php
// Valley X — STAGING deploy receiver: a copy of receiver.php that accepts only the staging branch and its own
// OIDC audience, and writes into its own folder (install it in the staging subdomain's document root, never in
// the production site's). Production keeps deploy/receiver.php unchanged.
// GitHub Actions POSTs the built site (a zip) here over HTTPS, because the host's firewall blocks FTP data.
// No shared secret: the request carries GitHub's own signed OIDC token, checked against GitHub's public
// keys — only a workflow of panzutti1/travel-partner-pro on the STAGING branch, asking for audience
// «valleyx-deploy-staging», can deploy here (the production receiver accepts only main + «valleyx-deploy»). Anything else gets a plain 404. Only static files are accepted (no PHP or scripts).
declare(strict_types=1);
// Works on PHP 7.1+.

const REPO = 'panzutti1/travel-partner-pro';
const REF = 'refs/heads/staging';
const AUDIENCE = 'valleyx-deploy-staging';
const ISSUER = 'https://token.actions.githubusercontent.com';
const JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const MAX_BYTES = 60 * 1024 * 1024;

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');

function deny(int $code = 404, string $msg = ''): void
{
    http_response_code($code);
    exit($msg === '' ? '' : $msg . "\n");
}

function b64u(string $s): string
{
    $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
    return $r === false ? '' : $r;
}

function der_len(int $n): string
{
    if ($n < 0x80) return chr($n);
    $b = '';
    while ($n > 0) { $b = chr($n & 0xff) . $b; $n >>= 8; }
    return chr(0x80 | strlen($b)) . $b;
}

/** An RSA public key (JWK n, e) as PEM. */
function rsa_pem(string $n, string $e): string
{
    $int = function (string $x): string {
        $x = ltrim($x, "\0");
        if ($x === '' || ord($x[0]) > 0x7f) $x = "\0" . $x;
        return "\x02" . der_len(strlen($x)) . $x;
    };
    $rsa = $int(b64u($n)) . $int(b64u($e));
    $rsa = "\x30" . der_len(strlen($rsa)) . $rsa;
    $bits = "\x03" . der_len(strlen($rsa) + 1) . "\0" . $rsa;
    $alg = "\x30\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00";
    $spki = "\x30" . der_len(strlen($alg . $bits)) . $alg . $bits;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

function fetch(string $url): string
{
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_FOLLOWLOCATION => true]);
        $r = curl_exec($c);
        curl_close($c);
        return is_string($r) ? $r : '';
    }
    $r = @file_get_contents($url);
    return is_string($r) ? $r : '';
}

/** GitHub's signing keys, cached for an hour (fetched again when a key id is unknown). */
function jwks(bool $fresh = false): array
{
    $cache = sys_get_temp_dir() . '/vx-github-jwks.json';
    if (!$fresh && is_file($cache) && filemtime($cache) > time() - 3600) {
        $j = json_decode((string) file_get_contents($cache), true);
        if (is_array($j)) return $j;
    }
    $raw = fetch(JWKS_URL);
    $j = json_decode($raw, true);
    if (!is_array($j) || !isset($j['keys'])) return [];
    @file_put_contents($cache, $raw);
    return $j;
}

/** The verified claims of a GitHub Actions OIDC token, or null. */
function verify_jwt(string $jwt, ?array $keys = null): ?array
{
    $parts = explode('.', $jwt);
    if (count($parts) !== 3) return null;
    [$h, $p, $s] = $parts;
    $head = json_decode(b64u($h), true);
    $claims = json_decode(b64u($p), true);
    if (!is_array($head) || !is_array($claims) || ($head['alg'] ?? '') !== 'RS256') return null;
    $kid = (string) ($head['kid'] ?? '');
    $find = function (array $set) use ($kid): ?array {
        foreach ($set['keys'] ?? [] as $k) if (($k['kid'] ?? '') === $kid && ($k['kty'] ?? '') === 'RSA') return $k;
        return null;
    };
    $key = $keys !== null ? $find($keys) : ($find(jwks()) ?? $find(jwks(true)));
    if ($key === null) return null;
    $ok = openssl_verify("$h.$p", b64u($s), rsa_pem((string) $key['n'], (string) $key['e']), OPENSSL_ALGO_SHA256);
    if ($ok !== 1) return null;
    $now = time();
    if (($claims['iss'] ?? '') !== ISSUER) return null;
    $aud = $claims['aud'] ?? '';
    if (!(is_array($aud) ? in_array(AUDIENCE, $aud, true) : $aud === AUDIENCE)) return null;
    if (($claims['repository'] ?? '') !== REPO || ($claims['ref'] ?? '') !== REF) return null;
    if (!isset($claims['exp']) || (int) $claims['exp'] < $now - 30) return null;
    if (isset($claims['nbf']) && (int) $claims['nbf'] > $now + 60) return null;
    return $claims;
}

/** Extract the zip over $root: static files only, no paths outside it, index.html written last. */
function deploy_zip(string $zipPath, string $root): int
{
    $z = new ZipArchive();
    if ($z->open($zipPath) !== true) deny(400, 'bad zip');
    $later = [];
    $n = 0;
    $put = function (int $i, string $name) use ($z, $root, &$n): void {
        $dest = $root . '/' . $name;
        if (!is_dir(dirname($dest)) && !@mkdir(dirname($dest), 0755, true)) deny(500, "mkdir failed: $name");
        $data = $z->getFromIndex($i);
        if ($data === false || file_put_contents($dest . '.vxnew', $data) === false || !rename($dest . '.vxnew', $dest))
            deny(500, "write failed: $name");
        $n++;
    };
    for ($i = 0; $i < $z->numFiles; $i++) {
        $name = (string) $z->getNameIndex($i);
        if ($name === '' || substr($name, -1) === '/') continue;
        if (strpos($name, '..') !== false || strpos($name, '\\') !== false || $name[0] === '/' || strpos($name, "\0") !== false)
            deny(400, "bad path: $name");
        if (preg_match('/\.(php\d?|phtml|phar|cgi|pl|py|sh|exe)$/i', $name)) deny(400, "blocked file: $name");
        if ($name === 'index.html') { $later[] = [$i, $name]; continue; }
        $put($i, $name);
    }
    foreach ($later as [$i, $name]) $put($i, $name);
    $z->close();
    return $n;
}

if (PHP_SAPI === 'cli') return; // loaded by the tests

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && isset($_GET['check'])) {
    // what the server can do (no secrets): used once after installing
    echo 'zip ', class_exists('ZipArchive') ? 'ok' : 'missing', "\n";
    echo 'openssl ', function_exists('openssl_verify') ? 'ok' : 'missing', "\n";
    echo 'github keys ', count(jwks(true)['keys'] ?? []) > 0 ? 'ok' : 'unreachable', "\n";
    echo 'post_max_size ', ini_get('post_max_size'), "\n";
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') deny();
$jwt = (string) ($_SERVER['HTTP_X_DEPLOY_JWT'] ?? '');
if ($jwt === '' || verify_jwt($jwt) === null) deny();
if (!class_exists('ZipArchive')) deny(500, 'ZipArchive missing on the server');

$tmp = tempnam(sys_get_temp_dir(), 'vxd');
$in = fopen('php://input', 'rb');
$out = fopen($tmp, 'wb');
$size = stream_copy_to_stream($in, $out, MAX_BYTES + 1);
fclose($in);
fclose($out);
if ($size < 100 || $size > MAX_BYTES) { @unlink($tmp); deny(400, 'bad size'); }
$n = deploy_zip($tmp, __DIR__);
@unlink($tmp);
echo "ok: $n files\n";
