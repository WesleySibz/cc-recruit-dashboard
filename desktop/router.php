<?php
// Router for PHP's built-in server in the desktop app. It does the job the .htaccess files do on
// Hostinger: only the API entry points (index, install, ics) can be requested inside /api, and
// hidden files are never served. Everything else is a static file from the built site.
declare(strict_types=1);

$path = rawurldecode((string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
$path = strtolower(str_replace('\\', '/', $path));
$path = preg_replace('#/+#', '/', $path);

$deny = static function (): bool {
    http_response_code(403);
    header('Content-Type: text/plain');
    echo 'Forbidden';
    return true;
};

// No parent folders, no hidden files (.htaccess, .secret.key, .vapid.pem), no Windows stream or
// short names that could reach the same file by another spelling.
if (str_contains($path, '..') || preg_match('#/\.#', $path) || str_contains($path, ':') || str_contains($path, '~')) {
    return $deny();
}
if (preg_match('#^/api(/|$)#', $path) && !preg_match('#^/api/(index|install|ics)\.php(/|$)#', $path)) {
    return $deny();
}
return false;
