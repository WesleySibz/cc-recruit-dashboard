<?php
// Web Push to installed phones/laptops (iPhone 16.4+ home-screen app, Android, desktop browsers).
// Standards only, no third-party service or library: VAPID (RFC 8292) signs who we are, and the
// message is encrypted end-to-end (RFC 8291, aes128gcm) so the push service cannot read it.
// Free: Apple/Google/Microsoft deliver web pushes at no cost.
declare(strict_types=1);

function b64u(string $bin): string { return rtrim(strtr(base64_encode($bin), '+/', '-_'), '='); }
function b64u_dec(string $s): string { return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4)); }

function ec_new(): OpenSSLAsymmetricKey
{
    $k = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    if (!$k) throw new RuntimeException('Could not create a key (OpenSSL): ' . openssl_error_string());
    return $k;
}

/** Uncompressed public point (65 bytes: 0x04 || X || Y). */
function ec_public_raw(OpenSSLAsymmetricKey $k): string
{
    $d = openssl_pkey_get_details($k)['ec'];
    return "\x04" . str_pad($d['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['y'], 32, "\0", STR_PAD_LEFT);
}

/** Import a browser's P-256 public key (65-byte point) as an OpenSSL key. */
function ec_public_from_raw(string $raw): OpenSSLAsymmetricKey
{
    if (strlen($raw) !== 65 || $raw[0] !== "\x04") throw new InvalidArgumentException('Bad subscription key');
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw; // SubjectPublicKeyInfo for prime256v1
    $pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
    $k = openssl_pkey_get_public($pem);
    if (!$k) throw new InvalidArgumentException('Bad subscription key');
    return $k;
}

/** VAPID key pair, created once and kept in the private storage folder. */
function vapid(): array
{
    static $v = null;
    if ($v) return $v;
    $file = storage_dir() . '/.vapid.pem';
    if (!is_file($file)) {
        openssl_pkey_export(ec_new(), $pem);
        file_put_contents($file, $pem);
        @chmod($file, 0600);
    }
    $priv = openssl_pkey_get_private((string)file_get_contents($file));
    return $v = ['private' => $priv, 'public' => ec_public_raw($priv)];
}

function hkdf_one(string $salt, string $ikm, string $info, int $len): string
{
    return substr(hash_hmac('sha256', $info . "\x01", hash_hmac('sha256', $ikm, $salt, true), true), 0, $len);
}

/** RFC 8291 encryption of $plaintext for one subscription. Returns the request body. */
function push_encrypt(string $plaintext, string $uaPublic, string $authSecret): string
{
    $as = ec_new();
    $asPublic = ec_public_raw($as);
    $ecdh = openssl_pkey_derive(ec_public_from_raw($uaPublic), $as, 32);
    if ($ecdh === false) throw new RuntimeException('Key agreement failed');
    $ikm = hkdf_one($authSecret, $ecdh, "WebPush: info\0" . $uaPublic . $asPublic, 32);
    $salt = random_bytes(16);
    $cek = hkdf_one($salt, $ikm, "Content-Encoding: aes128gcm\0", 16);
    $nonce = hkdf_one($salt, $ikm, "Content-Encoding: nonce\0", 12);
    $cipher = openssl_encrypt($plaintext . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    return $salt . pack('N', 4096) . chr(65) . $asPublic . $cipher . $tag;
}

/** ES256 JWT proving the message comes from this dashboard (VAPID). */
function vapid_jwt(string $endpoint): string
{
    $u = parse_url($endpoint);
    $aud = $u['scheme'] . '://' . $u['host'] . (isset($u['port']) ? ':' . $u['port'] : '');
    $sub = 'mailto:' . (row("SELECT email FROM users WHERE role IN ('owner', 'admin') ORDER BY id LIMIT 1")['email'] ?? 'owner@example.com');
    $input = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.' . b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => $sub]));
    openssl_sign($input, $der, vapid()['private'], OPENSSL_ALGO_SHA256);
    // DER (SEQUENCE of two INTEGERs) → raw 64-byte R||S as JWS requires.
    $p = 2 + (ord($der[1]) & 0x80 ? (ord($der[1]) & 0x7f) : 0);
    $rLen = ord($der[$p + 1]); $r = substr($der, $p + 2, $rLen); $p += 2 + $rLen;
    $sLen = ord($der[$p + 1]); $s = substr($der, $p + 2, $sLen);
    $fix = fn($n) => str_pad(ltrim($n, "\0"), 32, "\0", STR_PAD_LEFT);
    return $input . '.' . b64u($fix($r) . $fix($s));
}

/** Sends one push. Returns the HTTP status (201 = accepted; 404/410 = subscription gone). */
function push_send(array $sub, array $payload): int
{
    $body = push_encrypt(json_encode($payload, JSON_UNESCAPED_UNICODE), b64u_dec($sub['p256dh']), b64u_dec($sub['auth']));
    $headers = [
        'Content-Type: application/octet-stream', 'Content-Encoding: aes128gcm', 'TTL: 86400', 'Urgency: normal',
        'Authorization: vapid t=' . vapid_jwt($sub['endpoint']) . ', k=' . b64u(vapid()['public']),
        'Content-Length: ' . strlen($body),
    ];
    $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $headers), 'content' => $body, 'timeout' => 10, 'ignore_errors' => true]]);
    @file_get_contents($sub['endpoint'], false, $ctx);
    $status = 0;
    foreach ($http_response_header ?? [] as $h) if (preg_match('#^HTTP/\S+ (\d{3})#', $h, $m)) $status = (int)$m[1];
    return $status;
}

/** Push to every device of the owners (or one user). Short, name-free text: lock screens are visible to others. */
function push_notify(string $title, string $body, string $link = '', ?int $userId = null): int
{
    $subs = $userId
        ? rows('SELECT * FROM push_subs WHERE user_id = ?', [$userId])
        : rows("SELECT s.* FROM push_subs s JOIN users u ON u.id = s.user_id WHERE u.role = 'owner' AND u.active = 1");
    $sent = 0;
    foreach ($subs as $s) {
        try {
            $st = push_send($s, ['title' => $title, 'body' => $body, 'link' => $link, 'tag' => substr(md5($title), 0, 8)]);
            if ($st === 404 || $st === 410) q('DELETE FROM push_subs WHERE id = ?', [$s['id']]); // phone unsubscribed or app removed
            elseif ($st >= 200 && $st < 300) { q('UPDATE push_subs SET last_ok = ? WHERE id = ?', [now(), $s['id']]); $sent++; }
        } catch (Throwable $e) {
            error_log('[recruit] push: ' . $e->getMessage());
        }
    }
    return $sent;
}
