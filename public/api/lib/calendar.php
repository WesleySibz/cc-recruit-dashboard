<?php
// South African public holidays, pay-day rules and month helpers. No external calendar service.
declare(strict_types=1);

/** Easter Sunday (Anonymous Gregorian algorithm). */
function easter_sunday(int $y): DateTimeImmutable
{
    $a = $y % 19; $b = intdiv($y, 100); $c = $y % 100; $d = intdiv($b, 4); $e = $b % 4;
    $f = intdiv($b + 8, 25); $g = intdiv($b - $f + 1, 3); $h = (19 * $a + $b - $d - $g + 15) % 30;
    $i = intdiv($c, 4); $k = $c % 4; $l = (32 + 2 * $e + 2 * $i - $h - $k) % 7; $m = intdiv($a + 11 * $h + 22 * $l, 451);
    $month = intdiv($h + $l - 7 * $m + 114, 31); $day = (($h + $l - 7 * $m + 114) % 31) + 1;
    return new DateTimeImmutable(sprintf('%04d-%02d-%02d', $y, $month, $day));
}

/**
 * SA public holidays (Public Holidays Act 36 of 1994): a holiday on a Sunday moves to the Monday.
 * @return array<string, string> 'Y-m-d' => name
 */
function sa_public_holidays(int $y): array
{
    $fixed = [
        '01-01' => "New Year's Day", '03-21' => 'Human Rights Day', '04-27' => 'Freedom Day', '05-01' => "Workers' Day",
        '06-16' => 'Youth Day', '08-09' => "National Women's Day", '09-24' => 'Heritage Day', '12-16' => 'Day of Reconciliation',
        '12-25' => 'Christmas Day', '12-26' => 'Day of Goodwill',
    ];
    $out = [];
    foreach ($fixed as $md => $name) {
        $d = new DateTimeImmutable("$y-$md");
        $out[$d->format('Y-m-d')] = $name;
        if ($d->format('N') === '7') $out[$d->modify('+1 day')->format('Y-m-d')] = "$name (observed)";
    }
    $easter = easter_sunday($y);
    $out[$easter->modify('-2 days')->format('Y-m-d')] = 'Good Friday';
    $out[$easter->modify('+1 day')->format('Y-m-d')] = 'Family Day';
    ksort($out);
    return $out;
}

function is_working_day(DateTimeImmutable $d): bool
{
    return (int)$d->format('N') < 6 && !isset(sa_public_holidays((int)$d->format('Y'))[$d->format('Y-m-d')]);
}

/**
 * Pay date for a month. Rule: 'day:25' (that day), 'last' (last day) or 'last_working'.
 * If it falls on a weekend or public holiday it moves to the previous working day, so staff are never paid late.
 */
function pay_date(string $period, string $rule): DateTimeImmutable
{
    $first = new DateTimeImmutable("$period-01");
    $last = $first->modify('last day of this month');
    if (preg_match('/^day:(\d{1,2})$/', $rule, $m)) {
        $day = min((int)$m[1], (int)$last->format('j'));
        $d = $first->setDate((int)$first->format('Y'), (int)$first->format('n'), $day);
    } else {
        $d = $last;
    }
    while (!is_working_day($d)) $d = $d->modify('-1 day');
    return $d;
}

function period_label(string $period): string
{
    return (new DateTimeImmutable("$period-01"))->format('F Y');
}
