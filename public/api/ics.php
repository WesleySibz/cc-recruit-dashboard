<?php
// Private calendar feed (iCalendar). Add the link once in Google Calendar / Outlook / iPhone
// ("subscribe by URL") and meetings, pay days, report day and public holidays show on her phone.
// The long random token in the link is the only key; making a new link in Settings disables the old one.
declare(strict_types=1);
date_default_timezone_set('Africa/Johannesburg');
require __DIR__ . '/lib/app.php';
require_once __DIR__ . '/lib/tasks.php';

$token = (string)($_GET['t'] ?? '');
$u = strlen($token) === 48 ? row('SELECT * FROM users WHERE ics_token = ? AND active = 1', [$token]) : null;
if (!$u) { http_response_code(404); exit; }
$owner = $u['role'] === 'owner';
$u = ints($u, ['id', 'store_id']);
$u['stores'] = array_map('intval', array_column(rows('SELECT store_id FROM user_stores WHERE user_id = ?', [$u['id']]), 'store_id'));
$ids = store_ids($u) ?? [];

$esc = fn(string $s) => str_replace(["\\", ';', ',', "\r\n", "\n"], ['\\\\', '\;', '\,', '\n', '\n'], $s);
$fold = fn(string $line) => rtrim(chunk_split($line, 73, "\r\n "), "\r\n ");
$out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Recruitment Desk//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Recruitment Desk", "X-WR-TIMEZONE:Africa/Johannesburg", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"];
$stamp = gmdate('Ymd\THis\Z');
$add = function (string $uid, string $title, string $start, ?string $end, bool $allDay, string $desc = '', string $loc = '') use (&$out, $esc, $fold, $stamp) {
    $out[] = 'BEGIN:VEVENT';
    $out[] = "UID:$uid@recruitment-desk";
    $out[] = "DTSTAMP:$stamp";
    if ($allDay) {
        $out[] = 'DTSTART;VALUE=DATE:' . date('Ymd', strtotime($start));
        $out[] = 'DTEND;VALUE=DATE:' . date('Ymd', strtotime(($end ?: $start) . ' +1 day'));
    } else {
        $out[] = 'DTSTART;TZID=Africa/Johannesburg:' . date('Ymd\THis', strtotime($start));
        $out[] = 'DTEND;TZID=Africa/Johannesburg:' . date('Ymd\THis', strtotime($end ?: "$start +1 hour"));
    }
    $out[] = $fold('SUMMARY:' . $esc($title));
    if ($desc !== '') $out[] = $fold('DESCRIPTION:' . $esc($desc));
    if ($loc !== '') $out[] = $fold('LOCATION:' . $esc($loc));
    $out[] = 'END:VEVENT';
};

$from = date('Y-m-d', strtotime('-60 days'));
$events = $owner
    ? rows('SELECT * FROM events WHERE starts_at >= ? ORDER BY starts_at', [$from])
    : rows('SELECT * FROM events WHERE starts_at >= ? AND (user_id = ?' . ($ids ? ' OR store_id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ')' : '') . ') ORDER BY starts_at', [$from, $u['id'], ...$ids]);
foreach ($events as $e) $add("ev{$e['id']}", $e['title'], $e['starts_at'], $e['ends_at'], (bool)$e['all_day'], (string)$e['notes'], (string)$e['location']);

$rule = task_settings()['pay_day_rule'];
for ($i = -1; $i <= 12; $i++) {
    $period = date('Y-m', strtotime("first day of $i month"));
    if ($owner) {
        $pd = pay_date($period, $rule)->format('Y-m-d');
        $add("pay$period", 'Pay day', $pd, null, true, 'Open Recruitment Desk → Pay day');
    }
    $last = date('Y-m-t', strtotime("$period-01"));
    if ($owner) $add("rep$period", 'Monthly report created', $last, null, true, 'Recruitment Desk creates the ' . period_label($period) . ' report today.');
}
foreach ([(int)date('Y'), (int)date('Y') + 1] as $y) foreach (sa_public_holidays($y) as $d => $name) $add("hol$d", "Public holiday: $name", $d, null, true);

$out[] = 'END:VCALENDAR';
header('Content-Type: text/calendar; charset=utf-8');
header('Cache-Control: private, max-age=900');
echo implode("\r\n", $out) . "\r\n";
