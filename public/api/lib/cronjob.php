<?php
// The scheduled job (api/cron.php): what it should contain, whether it is running, and the
// exact line to paste into Hostinger hPanel → Advanced → Cron Jobs.
// cron.php writes a heartbeat each run; System → "Re-check" compares the file with the copy
// below and rewrites it if it is missing or was changed.
declare(strict_types=1);

const CRON_VERSION = 2;
const CRON_EVERY_MINUTES = 15;

function cron_template(): string
{
    return <<<'PHP'
<?php
// Scheduled jobs (version 2). Hostinger hPanel → Advanced → Cron Jobs, every 15 minutes.
// The exact command is shown in the dashboard under System → Reminders & cron job.
// 1. Checks the CV inbox (if switched on).  2. Pay-day reminders, month-end notice, monthly report, review nudges.
// Runs only from the command line; web requests to this file are refused by .htaccess too.
// Do not edit: System → Re-check restores this file if it was changed.
declare(strict_types=1);
date_default_timezone_set('Africa/Johannesburg');

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
require __DIR__ . '/lib/app.php';
require_once __DIR__ . '/lib/inbox.php';
require_once __DIR__ . '/lib/tasks.php';

// Heartbeat: lets the System page show that the cron job is really running.
set_setting('cron_last_run', now());
set_setting('cron_version', '2');
set_setting('cron_php', PHP_BINARY);

$failed = false;
$log = [];
if (setting('inbox_enabled', '0') === '1') {
    $r = inbox_run();
    $log[] = "CV inbox: checked {$r['checked']}, new {$r['imported']}, updated {$r['updated']}, skipped {$r['skipped']}"
        . ($r['errors'] ? ' — ' . implode('; ', $r['errors']) : '');
    $failed = (bool)$r['errors'];
} else {
    $log[] = 'CV inbox is switched off in Settings.';
}
try {
    $done = daily_tasks();
    $log[] = 'Reminders: ' . ($done ? implode(', ', $done) : 'nothing due');
} catch (Throwable $e) {
    error_log('[recruit] daily_tasks: ' . $e->getMessage());
    $log[] = 'Reminders failed: ' . $e->getMessage();
    $failed = true;
}
set_setting('cron_last_result', ($failed ? 'Problem: ' : 'OK: ') . implode(' | ', $log));
echo date('Y-m-d H:i') . ' ' . implode("\n", $log) . "\n";
exit($failed ? 1 : 0);

PHP;
}

function cron_path(): string
{
    return dirname(__DIR__) . '/cron.php';
}

/** Is the cron job installed, unchanged and running? Plus the line to paste into hPanel. */
function cron_status(): array
{
    $path = cron_path();
    $exists = is_file($path);
    $intact = $exists && hash_equals(hash('sha256', cron_template()), hash_file('sha256', $path));
    $last = (string)setting('cron_last_run', '');
    $ago = $last === '' ? null : (int)floor((time() - strtotime($last)) / 60);
    $state = $ago === null ? 'never' : ($ago <= CRON_EVERY_MINUTES * 2 + 5 ? 'active' : 'late');
    $php = (string)setting('cron_php', '');
    // Hostinger runs PHP from /usr/bin/php; once the job has run we know the exact binary it used.
    if ($php === '' || !str_starts_with($php, '/')) $php = '/usr/bin/php';
    return [
        'state' => $state,
        'last_run' => $last,
        'minutes_ago' => $ago,
        'last_result' => (string)setting('cron_last_result', ''),
        'script' => !$exists ? 'missing' : ($intact ? 'ok' : 'changed'),
        'version' => (int)setting('cron_version', 0),
        'expected_version' => CRON_VERSION,
        'every_minutes' => CRON_EVERY_MINUTES,
        'schedule' => '*/' . CRON_EVERY_MINUTES . ' * * * *',
        'command' => $php . ' ' . str_replace('\\', '/', $path),
        'fallback_last_run' => (string)setting('tasks_fallback_run', ''),
    ];
}

/** Writes cron.php from the copy above when it is missing or was changed. Returns what it did. */
function cron_repair(): string
{
    $path = cron_path();
    $want = cron_template();
    if (is_file($path) && hash_equals(hash('sha256', $want), hash_file('sha256', $path))) return 'ok';
    $was = is_file($path) ? 'changed' : 'missing';
    if (@file_put_contents($path, $want, LOCK_EX) === false) throw new RuntimeException('Could not write api/cron.php — check folder permissions (755)');
    @chmod($path, 0644);
    return $was === 'missing' ? 'created' : 'restored';
}

/**
 * Safety net when the cron job is not running: reminders still go out when someone opens the
 * dashboard (at most every 30 minutes). Everything daily_tasks() sends is de-duplicated.
 */
function tasks_fallback(): void
{
    $cron = (string)setting('cron_last_run', '');
    if ($cron !== '' && time() - strtotime($cron) < 3600) return; // cron is doing its job
    $last = (string)setting('tasks_fallback_run', '');
    if ($last !== '' && time() - strtotime($last) < 1800) return;
    set_setting('tasks_fallback_run', now());
    try {
        require_once __DIR__ . '/tasks.php';
        daily_tasks();
    } catch (Throwable $e) {
        error_log('[recruit] tasks fallback: ' . $e->getMessage());
    }
}
