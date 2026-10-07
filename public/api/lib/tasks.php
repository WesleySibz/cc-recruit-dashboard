<?php
// Daily jobs run by cron.php: pay-day reminders, month-end notice, automatic monthly report,
// overdue-review nudges. Each notification is created once (dedupe key) and, if switched on,
// also emailed to the owner's own Gmail using the CV-inbox app password. No paid services.
declare(strict_types=1);

require_once __DIR__ . '/calendar.php';
require_once __DIR__ . '/inbox.php';

const TASK_DEFAULTS = ['pay_day_rule' => 'day:25', 'pay_reminder_days' => '3', 'report_notice_days' => '3', 'notify_email' => '1'];

function task_settings(): array
{
    $s = TASK_DEFAULTS;
    foreach (rows("SELECT name, value FROM settings WHERE name IN ('pay_day_rule', 'pay_reminder_days', 'report_notice_days', 'notify_email')") as $r) $s[$r['name']] = $r['value'];
    return $s;
}

/** Creates a notification once per key. Returns true if it was new. */
function notify(string $key, string $kind, string $title, string $body, string $link = '', array $attachments = []): bool
{
    if (row('SELECT id FROM notifications WHERE dedupe_key = ?', [$key])) return false;
    q('INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key, created_at) VALUES (NULL, ?, ?, ?, ?, ?, ?)', [$kind, $title, $body, $link, $key, now()]);
    try { // phone notification: first line only, and no staff names on the lock screen
        require_once __DIR__ . '/push.php';
        push_notify($title, $kind === 'review' ? 'Open Employees to see who' : strtok($body, "\r\n"), $link);
    } catch (Throwable $e) { error_log('[recruit] push: ' . $e->getMessage()); }
    $t = task_settings();
    $mail = inbox_settings();
    if ($t['notify_email'] === '1' && $mail['inbox_user'] !== '' && $mail['inbox_pass'] !== '') {
        try {
            smtp_send($mail, $mail['inbox_user'], "Recruitment Desk: $title", "$body\r\n\r\n— Recruitment Desk", $attachments);
        } catch (Throwable $e) {
            error_log('[recruit] notify email: ' . $e->getMessage());
        }
    }
    return true;
}

function daily_tasks(?DateTimeImmutable $now = null): array
{
    $now ??= new DateTimeImmutable('now');
    $today = $now->setTime(0, 0);
    $t = task_settings();
    $done = [];
    $period = $today->format('Y-m');
    $monthEnd = $today->modify('last day of this month');
    $daysLeft = (int)$today->diff($monthEnd)->days;

    // 1. Pay-day reminder (a few days before) and on the day itself.
    $pd = pay_date($period, $t['pay_day_rule']);
    $daysToPay = (int)$today->diff($pd)->format('%r%a');
    $summary = payrun_summary($period);
    if ($daysToPay > 0 && $daysToPay <= (int)$t['pay_reminder_days']) {
        if (notify("pay-reminder-$period", 'pay', 'Pay day is ' . $pd->format('l j F'),
            "Pay day for " . period_label($period) . " is " . $pd->format('l j F') . " ({$daysToPay} day" . ($daysToPay > 1 ? 's' : '') . " away).\r\n"
            . "{$summary['count']} employees, about R " . number_format($summary['total'], 0, '.', ' ') . " in total.\r\n"
            . "Open the dashboard → Pay day to check amounts and bank details before you pay.", '#/payday')) $done[] = 'pay-reminder';
    }
    if ($daysToPay === 0 && notify("pay-today-$period", 'pay', 'Pay day is today',
        "Today is pay day for " . period_label($period) . ". {$summary['count']} employees, about R " . number_format($summary['total'], 0, '.', ' ') . ". Tick each person off in Pay day as you pay them.", '#/payday')) $done[] = 'pay-today';

    // 2. Month-end notice.
    $notice = (int)$t['report_notice_days'];
    if ($daysLeft > 0 && $daysLeft <= $notice) {
        if (notify("report-notice-$period", 'report', 'Monthly report on ' . $monthEnd->format('j F'),
            "The " . period_label($period) . " report will be created automatically on " . $monthEnd->format('l j F') . ".\r\n"
            . "Before then, update stages, reviews and pay so the report is complete.", '#/reports')) $done[] = 'report-notice';
    }

    // 3. Monthly report: on the last day from 18:00, or catch up early next month if it was missed.
    $targets = [];
    if ($daysLeft === 0 && (int)$now->format('G') >= 18) $targets[] = $period;
    if ((int)$today->format('j') <= 5) $targets[] = $today->modify('first day of last month')->format('Y-m');
    foreach ($targets as $p) {
        if (row('SELECT id FROM monthly_reports WHERE period = ?', [$p])) continue;
        $data = build_monthly_report($p);
        q("INSERT INTO monthly_reports (period, data, created_by, created_at) VALUES (?, ?, 'auto', ?)", [$p, json_encode($data), now()]);
        audit(null, 'monthly_report', 'Monthly report created automatically for ' . period_label($p));
        notify("report-ready-$p", 'report', period_label($p) . ' report is ready',
            report_text_summary($data) . "\r\n\r\nThe full report is attached (opens in Excel) and is also under Reports → Monthly reports.", '#/reports',
            [['name' => "monthly-report-$p.csv", 'mime' => 'text/csv', 'content' => report_csv($data)]]);
        $done[] = "report-$p";
    }

    // 4. Overdue reviews, once a week (Mondays).
    if ($now->format('N') === '1') {
        $overdue = overdue_reviews($today);
        if ($overdue) notify('reviews-' . $now->format('o-\WW'), 'review', count($overdue) . ' staff review' . (count($overdue) > 1 ? 's' : '') . ' overdue',
            'Overdue: ' . implode(', ', array_slice($overdue, 0, 10)) . (count($overdue) > 10 ? ' and more' : '') . '.', '#/employees');
    }
    set_setting('tasks_last_run', now());
    return $done;
}

function payrun_summary(string $period): array
{
    require_once __DIR__ . '/pay.php';
    $count = 0; $total = 0; $extras = 0; $deductions = 0; $paid = 0;
    foreach (pay_people($period) as $e) {
        $l = pay_line($e, $period);
        $count++;
        $total += $l['total_cents'] ?? 0; $extras += $l['extras_cents']; $deductions += $l['deductions_cents'];
        if ($l['paid_at']) $paid++;
    }
    // Rands for messages; cents kept for the report.
    return ['count' => $count, 'total' => (int)round($total / 100), 'total_cents' => $total, 'extras_cents' => $extras, 'deductions_cents' => $deductions, 'paid' => $paid];
}

function overdue_reviews(DateTimeImmutable $today): array
{
    $cycle = (int)setting('review_cycle_months', 6);
    $out = [];
    foreach (rows("SELECT * FROM employees WHERE status <> 'left'") as $e) {
        $last = row('SELECT review_date, next_review FROM reviews WHERE employee_id = ? ORDER BY review_date DESC LIMIT 1', [$e['id']]);
        if ($last && $last['next_review']) $due = new DateTimeImmutable($last['next_review']);
        elseif ($last) $due = (new DateTimeImmutable($last['review_date']))->modify("+$cycle months");
        elseif ($e['start_date']) $due = (new DateTimeImmutable($e['start_date']))->modify('+' . ($e['status'] === 'probation' ? 3 : $cycle) . ' months');
        else continue;
        if ($due < $today) $out[] = trim("{$e['first_name']} {$e['last_name']}");
    }
    return $out;
}

/** Snapshot of the month. No ID numbers or bank details, so it is safe to email to the owner. */
function build_monthly_report(string $period): array
{
    $start = "$period-01 00:00:00";
    $endDate = (new DateTimeImmutable("$period-01"))->modify('last day of this month')->format('Y-m-d');
    $end = "$endDate 23:59:59";
    $stores = rows('SELECT id, name FROM stores ORDER BY name');
    $storeRows = [];
    foreach ($stores as $s) {
        $sid = (int)$s['id'];
        $apps = (int)row('SELECT COUNT(*) n FROM candidates WHERE store_id = ? AND created_at BETWEEN ? AND ?', [$sid, $start, $end])['n'];
        $hires = rows('SELECT created_at, hired_at FROM candidates WHERE store_id = ? AND hired_at BETWEEN ? AND ?', [$sid, $start, $end]);
        $days = array_map(fn($h) => (int)round((strtotime($h['hired_at']) - strtotime($h['created_at'])) / 86400), $hires);
        sort($days);
        $head = (int)row("SELECT COUNT(*) n FROM employees WHERE store_id = ? AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date > ?)", [$sid, $endDate, $endDate])['n'];
        $storeRows[] = [
            'store' => trim(str_ireplace('Cash Converters', '', $s['name'])),
            'applications' => $apps,
            'from_email' => (int)row("SELECT COUNT(*) n FROM candidates WHERE store_id = ? AND origin = 'email' AND created_at BETWEEN ? AND ?", [$sid, $start, $end])['n'],
            'hired' => count($hires),
            'median_days_to_hire' => $days ? $days[intdiv(count($days), 2)] : null,
            'not_successful' => (int)row("SELECT COUNT(*) n FROM candidates WHERE store_id = ? AND stage = 'rejected' AND closed_at BETWEEN ? AND ?", [$sid, $start, $end])['n'],
            'headcount' => $head,
            'starters' => (int)row('SELECT COUNT(*) n FROM employees WHERE store_id = ? AND start_date BETWEEN ? AND ?', [$sid, "$period-01", $endDate])['n'],
            'leavers' => (int)row('SELECT COUNT(*) n FROM employees WHERE store_id = ? AND end_date BETWEEN ? AND ?', [$sid, "$period-01", $endDate])['n'],
            'reviews_done' => (int)row('SELECT COUNT(*) n FROM reviews r JOIN employees e ON e.id = r.employee_id WHERE e.store_id = ? AND r.review_date BETWEEN ? AND ?', [$sid, "$period-01", $endDate])['n'],
            'avg_review' => ($v = row('SELECT AVG(r.overall) a FROM reviews r JOIN employees e ON e.id = r.employee_id WHERE e.store_id = ? AND r.review_date BETWEEN ? AND ?', [$sid, "$period-01", $endDate])['a']) !== null ? round((float)$v, 1) : null,
        ];
    }
    $sources = [];
    foreach (rows('SELECT source, COUNT(*) n, SUM(CASE WHEN hired_at IS NOT NULL THEN 1 ELSE 0 END) h FROM candidates WHERE created_at BETWEEN ? AND ? GROUP BY source ORDER BY n DESC', [$start, $end]) as $r) {
        $sources[] = ['source' => $r['source'] ?: 'Not recorded', 'applications' => (int)$r['n'], 'hired' => (int)$r['h']];
    }
    $pay = payrun_summary($period);
    $paid = $pay['paid'];
    $totals = ['applications' => 0, 'hired' => 0, 'headcount' => 0, 'starters' => 0, 'leavers' => 0, 'reviews_done' => 0, 'from_email' => 0];
    foreach ($storeRows as $r) foreach ($totals as $k => $_) $totals[$k] += $r[$k];
    return [
        'period' => $period, 'label' => period_label($period), 'generated_at' => now(),
        'totals' => $totals, 'stores' => $storeRows, 'sources' => $sources,
        'pay' => [
            'pay_date' => pay_date($period, task_settings()['pay_day_rule'])->format('Y-m-d'), 'employees' => $pay['count'], 'total' => $pay['total'],
            'bonuses_incentives' => (int)round($pay['extras_cents'] / 100), 'deductions' => (int)round($pay['deductions_cents'] / 100), 'marked_paid' => $paid,
        ],
        'reviews_overdue' => count(overdue_reviews(new DateTimeImmutable($endDate))),
        'compliance' => [
            'missing_consent' => (int)row('SELECT COUNT(*) n FROM candidates WHERE purged = 0 AND consent_given = 0')['n'],
        ],
    ];
}

function report_text_summary(array $d): string
{
    $t = $d['totals'];
    return "{$d['label']} in short:\r\n"
        . "• {$t['applications']} applications ({$t['from_email']} by email), {$t['hired']} hired\r\n"
        . "• {$t['headcount']} staff at month end ({$t['starters']} started, {$t['leavers']} left)\r\n"
        . "• {$t['reviews_done']} reviews done, {$d['reviews_overdue']} overdue\r\n"
        . "• Pay: {$d['pay']['employees']} employees, R " . number_format($d['pay']['total'], 0, '.', ' ') . ", {$d['pay']['marked_paid']} marked paid";
}

function report_csv(array $d): string
{
    $rows = [['Section', 'Item', 'Store', 'Value']];
    foreach ($d['totals'] as $k => $v) $rows[] = ['Totals', str_replace('_', ' ', $k), 'All', $v];
    foreach ($d['stores'] as $s) foreach ($s as $k => $v) if ($k !== 'store') $rows[] = ['Stores', str_replace('_', ' ', $k), $s['store'], $v ?? ''];
    foreach ($d['sources'] as $s) { $rows[] = ['Sources', 'applications', $s['source'], $s['applications']]; $rows[] = ['Sources', 'hired', $s['source'], $s['hired']]; }
    foreach ($d['pay'] as $k => $v) $rows[] = ['Pay', str_replace('_', ' ', $k), 'All', $v];
    $rows[] = ['Reviews', 'overdue at month end', 'All', $d['reviews_overdue']];
    $rows[] = ['Compliance', 'candidates missing consent', 'All', $d['compliance']['missing_consent']];
    $out = "\xEF\xBB\xBF";
    foreach ($rows as $r) $out .= implode(',', array_map(fn($c) => '"' . str_replace('"', '""', (string)$c) . '"', $r)) . "\r\n";
    return $out;
}
