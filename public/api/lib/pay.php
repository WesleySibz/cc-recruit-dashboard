<?php
// Pay day: works out what each person is owed this month (base pay + bonuses, incentives,
// commission, overtime, expense refunds − deductions) and records who has been paid.
// The money itself is sent from the owner's own banking; this prepares, checks and records it.
declare(strict_types=1);

const PAY_KINDS = [
    'bonus' => 1, 'incentive' => 1, 'commission' => 1, 'overtime' => 1, 'expense' => 1, // added
    'deduction' => -1, 'advance' => -1,                                                     // taken off (need written consent)
    'paye' => -1, 'uif' => -1,                                                              // taken off by law
];

/** Base pay in cents for a month: override if set, else monthly rate, else hours × hourly rate. */
function base_cents(array $e, ?array $run): ?int
{
    if ($run && $run['base_cents'] !== null) return (int)$run['base_cents'];
    if ($e['pay_rate'] === null || $e['pay_rate'] === '') return null;
    $rate = (int)$e['pay_rate'] * 100;
    if ($e['pay_type'] === 'monthly') return $rate;
    if ($e['pay_type'] === 'hourly') return $run && $run['hours'] !== null ? (int)round($rate * (float)$run['hours']) : null;
    if ($e['pay_type'] === 'weekly') return (int)round($rate * 52 / 12); // weekly rate as a monthly figure
    return null;
}

/** One person's line for the month. */
function pay_line(array $e, string $period): array
{
    $run = row('SELECT * FROM pay_runs WHERE period = ? AND employee_id = ?', [$period, $e['id']]);
    $items = rows('SELECT id, kind, label, amount_cents, consent_note, created_at FROM pay_items WHERE period = ? AND employee_id = ? ORDER BY id', [$period, $e['id']]);
    $base = base_cents($e, $run);
    $add = 0; $less = 0;
    foreach ($items as &$it) {
        $it['id'] = (int)$it['id']; $it['amount_cents'] = (int)$it['amount_cents'];
        if ((PAY_KINDS[$it['kind']] ?? 1) > 0) $add += $it['amount_cents']; else $less += $it['amount_cents'];
    }
    unset($it);
    $total = $base === null ? null : max(0, $base + $add - $less);
    return [
        'base_cents' => $base, 'base_override' => $run && $run['base_cents'] !== null, 'hours' => $run['hours'] ?? null,
        'items' => $items, 'extras_cents' => $add, 'deductions_cents' => $less, 'total_cents' => $total,
        'paid_cents' => $run && $run['paid_cents'] !== null ? (int)$run['paid_cents'] : null,
        'paid_at' => $run['paid_at'] ?? null, 'reference' => $run['reference'] ?? '', 'note' => $run['note'] ?? '',
    ];
}

/** Everyone on the payroll for a month: current staff, plus anyone who left during that month. */
function pay_people(string $period): array
{
    $end = (new DateTimeImmutable("$period-01"))->modify('last day of this month')->format('Y-m-d');
    return rows(
        "SELECT * FROM employees WHERE (start_date IS NULL OR start_date <= ?) AND (status <> 'left' OR (end_date IS NOT NULL AND end_date >= ?))
         ORDER BY store_id, last_name, first_name", [$end, "$period-01"]
    );
}

function ensure_run(string $period, int $employeeId): array
{
    $r = row('SELECT * FROM pay_runs WHERE period = ? AND employee_id = ?', [$period, $employeeId]);
    if ($r) return $r;
    q('INSERT INTO pay_runs (period, employee_id, created_at) VALUES (?, ?, ?)', [$period, $employeeId, now()]);
    return row('SELECT * FROM pay_runs WHERE period = ? AND employee_id = ?', [$period, $employeeId]);
}

function rands(?int $cents): string
{
    return $cents === null ? '' : number_format($cents / 100, 2, '.', '');
}
