<?php
// Command-line helper for the desktop launcher (never served: it sits outside the www folder).
//   php tool.php status         prints "installed" once a login exists, otherwise "new"
//   php tool.php backup <file>  writes a consistent copy of the database to <file>
declare(strict_types=1);
date_default_timezone_set('Africa/Johannesburg');
if (PHP_SAPI !== 'cli') exit(1);
require __DIR__ . '/www/api/lib/app.php';

$cmd = $argv[1] ?? '';
if ($cmd === 'status') {
    try {
        $n = (int)(row('SELECT COUNT(*) AS n FROM users')['n'] ?? 0);
    } catch (Throwable $e) {
        $n = 0; // no tables yet
    }
    echo $n > 0 ? 'installed' : 'new';
    exit(0);
}
if ($cmd === 'backup' && !empty($argv[2])) {
    if (is_file($argv[2])) exit(0);
    // VACUUM INTO gives a complete copy even while the dashboard is in use.
    db()->exec('VACUUM INTO ' . db()->quote($argv[2]));
    echo 'ok';
    exit(0);
}
fwrite(STDERR, "usage: php tool.php status | backup <file>\n");
exit(2);
