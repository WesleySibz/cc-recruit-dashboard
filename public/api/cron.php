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
