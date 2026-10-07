<?php
// Recruitment Desk API — single entry point: index.php?r=<route>
//
// Access model: every route is checked against the role's permissions (ROUTE_PERMS below,
// roles in lib/app.php → ROLE_PERMS). Store-bound roles only ever see their own store(s).
//   admin        — IT support: logins, stores, system health and maintenance. No CVs, staff or pay.
//   owner        — the business owner: everything, all stores.
//   area_manager — hiring and staff for the stores they are given.
//   manager      — hiring and staff for their one store.
//   assistant    — front counter: captures CVs for their store only.
//   payroll      — pay day for all stores; no CVs, reviews or settings.
// Destructive actions (delete store/user/candidate, purge) also require the password again.
declare(strict_types=1);
date_default_timezone_set('Africa/Johannesburg');
require __DIR__ . '/lib/app.php';
require_once __DIR__ . '/lib/inbox.php'; // IMAP importer, CV review, set_setting()
require_once __DIR__ . '/lib/tasks.php';  // pay day, reminders, monthly report, SA holidays
require_once __DIR__ . '/lib/pay.php';    // pay lines: base + extras − deductions
require_once __DIR__ . '/lib/cronjob.php'; // cron job health, repair and the fallback runner

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');

set_exception_handler(function (Throwable $e) {
    error_log('[recruit] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    fail('Server error — please try again', 500);
});

$route = $_GET['r'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

if ($route === 'health') {
    json(['ok' => true]);
}

// Public Apply page (no login). Same-origin requests only: the page sends the custom header.
if ($route === 'public_jobs') {
    require_once __DIR__ . '/lib/apply.php';
    json(public_jobs());
}
if ($route === 'public_apply' && $method === 'POST') {
    if (($_SERVER['HTTP_X_CC_REQUEST'] ?? '') !== '1') fail('Bad request', 403);
    require_once __DIR__ . '/lib/apply.php';
    json(public_apply());
}

start_session();

// CSRF: every POST must carry a custom header, which a cross-site form or image cannot send.
if ($method === 'POST' && ($_SERVER['HTTP_X_CC_REQUEST'] ?? '') !== '1') {
    fail('Bad request', 403);
}

if ($route === 'me') {
    $u = current_user();
    $u ? json(['user' => $u]) : fail('Not signed in', 401);
}

if ($route === 'login' && $method === 'POST') {
    $ip = client_ip();
    $since = date('Y-m-d H:i:s', time() - 900);
    $recent = (int)row('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND attempted_at > ?', [$ip, $since])['n'];
    if ($recent >= 5) fail('Too many attempts. Wait 15 minutes and try again.', 429);
    $b = body();
    $u = row('SELECT * FROM users WHERE email = ? AND active = 1', [strtolower(str($b['email'] ?? ''))]);
    if (!$u || !password_verify((string)($b['password'] ?? ''), $u['password_hash'])) {
        q('INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)', [$ip, now()]);
        fail('Email or password is incorrect', 401);
    }
    q('DELETE FROM login_attempts WHERE ip = ?', [$ip]);
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$u['id'];
    $_SESSION['seen'] = time();
    audit(null, 'login', 'Signed in');
    json(['user' => current_user()]);
}

// Quick unlock on a trusted device: a long random device key (kept on the phone) + a 4-digit PIN.
// 5 wrong PINs remove the PIN from that device, so the full password is needed again.
if ($route === 'pin_login' && $method === 'POST') {
    $ip = client_ip();
    $since = date('Y-m-d H:i:s', time() - 900);
    if ((int)row('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND attempted_at > ?', [$ip, $since])['n'] >= 10) fail('Too many attempts. Wait 15 minutes, or sign in with your password.', 429);
    $b = body();
    $dev = row('SELECT d.*, u.active FROM user_devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ?', [hash('sha256', (string)($b['token'] ?? ''))]);
    if (!$dev || !(int)$dev['active']) fail('PIN unlock is not set up on this device. Sign in with your password.', 404);
    if (!password_verify((string)($b['pin'] ?? ''), $dev['pin_hash'])) {
        q('INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)', [$ip, now()]);
        $failed = (int)$dev['failed'] + 1;
        if ($failed >= 5) {
            q('DELETE FROM user_devices WHERE id = ?', [$dev['id']]);
            $_SESSION['uid'] = (int)$dev['user_id']; audit(null, 'pin', 'PIN removed from a device after 5 wrong attempts'); unset($_SESSION['uid']);
            fail('Too many wrong PINs. PIN unlock was switched off. Sign in with your password.', 403);
        }
        q('UPDATE user_devices SET failed = ? WHERE id = ?', [$failed, $dev['id']]);
        fail('Wrong PIN. ' . (5 - $failed) . ' tries left.', 401);
    }
    q('UPDATE user_devices SET failed = 0, last_used = ? WHERE id = ?', [now(), $dev['id']]);
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$dev['user_id'];
    $_SESSION['seen'] = time();
    audit(null, 'login', 'Signed in with PIN (' . $dev['label'] . ')');
    json(['user' => current_user()]);
}

if ($route === 'logout') {
    if (!empty($_SESSION['uid'])) audit(null, 'logout', 'Signed out');
    $_SESSION = [];
    session_destroy();
    json(['ok' => true]);
}

// Forgot password: an 8-digit code is emailed (through the connected Gmail) and works for 15 minutes.
// The code is stored hashed, allows 5 tries, and the answer never reveals whether an email has a login.
const RESET_MINUTES = 15;

function reset_throttle(): void
{
    $ip = client_ip();
    $since = date('Y-m-d H:i:s', time() - 900);
    if ((int)row('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND attempted_at > ?', [$ip, $since])['n'] >= 8) {
        fail('Too many attempts. Wait 15 minutes and try again.', 429);
    }
    q('INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)', [$ip, now()]);
}

if ($route === 'reset_request' && $method === 'POST') {
    require_once __DIR__ . '/lib/inbox.php';
    reset_throttle();
    $mail = inbox_settings();
    if ($mail['inbox_user'] === '' || $mail['inbox_pass'] === '') {
        fail('Password reset by email is not switched on yet. Ask the owner or IT support to reset your password.', 503);
    }
    $email = strtolower(str(body()['email'] ?? '', 190));
    $u = filter_var($email, FILTER_VALIDATE_EMAIL) ? row('SELECT id, name, email FROM users WHERE email = ? AND active = 1', [$email]) : null;
    $recent = $u ? (int)row('SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > ?', [$u['id'], date('Y-m-d H:i:s', time() - 3600)])['n'] : 0;
    if ($u && $recent < 3) {
        $code = str_pad((string)random_int(0, 99999999), 8, '0', STR_PAD_LEFT);
        $expires = time() + RESET_MINUTES * 60;
        q('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL', [$u['id']]);
        q('INSERT INTO password_resets (user_id, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)',
            [$u['id'], password_hash($code, PASSWORD_DEFAULT), date('Y-m-d H:i:s', $expires), now()]);
        $first = strtok($u['name'], ' ');
        $body = "Hi $first,\r\n\r\nYour Recruitment Desk code is:\r\n\r\n    " . substr($code, 0, 4) . ' ' . substr($code, 4) . "\r\n\r\n"
            . 'It works for ' . RESET_MINUTES . ' minutes (until ' . date('H:i', $expires) . ") and only once.\r\n\r\n"
            . "If you did not ask for this, ignore this email. Your password stays the same.\r\n\r\n— Recruitment Desk";
        try {
            smtp_send($mail, $u['email'], 'Your Recruitment Desk password code', $body);
            $_SESSION['uid'] = (int)$u['id']; audit(null, 'password', 'Password reset code emailed'); unset($_SESSION['uid']);
        } catch (Throwable $e) {
            error_log('[recruit] reset email: ' . $e->getMessage());
            fail('The email could not be sent right now. Try again in a few minutes.', 502);
        }
    }
    json(['ok' => true, 'minutes' => RESET_MINUTES]);
}

if ($route === 'reset_confirm' && $method === 'POST') {
    reset_throttle();
    $b = body();
    $email = strtolower(str($b['email'] ?? '', 190));
    $code = preg_replace('/\D+/', '', (string)($b['code'] ?? ''));
    $next = (string)($b['password'] ?? '');
    if (strlen($next) < 10) fail('Use at least 10 characters for the new password');
    $u = row('SELECT id, email FROM users WHERE email = ? AND active = 1', [$email]);
    $r = $u ? row('SELECT * FROM password_resets WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', [$u['id'], now()]) : null;
    if (!$r || (int)$r['attempts'] >= 5) fail('That code is wrong or has expired. Ask for a new one.', 400);
    if (strlen($code) !== 8 || !password_verify($code, $r['code_hash'])) {
        q('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', [$r['id']]);
        $left = 4 - (int)$r['attempts'];
        fail($left > 0 ? "That code is wrong. $left tries left." : 'That code is wrong or has expired. Ask for a new one.', 400);
    }
    q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($next, PASSWORD_DEFAULT), $u['id']]);
    q('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now(), $u['id']]);
    // A reset also switches off PIN unlock on every phone, in case one was lost.
    q('DELETE FROM user_devices WHERE user_id = ?', [$u['id']]);
    $_SESSION['uid'] = (int)$u['id']; audit(null, 'password', 'Password reset with an emailed code'); unset($_SESSION['uid']);
    q('DELETE FROM login_attempts WHERE ip = ?', [client_ip()]);
    json(['ok' => true]);
}

$user = require_user();

// Routes not listed here are personal (own desk, calendar, notebook, PIN, alerts, password).
$ROUTE_PERMS = [
    'candidate' => 'candidates.view', 'doc' => 'candidates.view',
    'candidate_save' => 'candidates.edit', 'possible_hire' => 'candidates.edit', 'note' => 'candidates.edit', 'upload' => 'candidates.edit', 'rereview' => 'candidates.edit',
    'stage' => 'candidates.decide', 'check' => 'candidates.decide', 'doc_delete' => 'candidates.decide',
    'candidate_delete' => 'candidates.delete', 'purge' => 'candidates.delete', 'export' => 'candidates.export',
    'vacancy_save' => 'vacancies.manage', 'vacancy_delete' => 'vacancies.manage',
    'store_save' => 'stores.manage', 'store_active' => 'stores.manage', 'store_delete' => 'stores.manage',
    'user_save' => 'users.manage', 'user_active' => 'users.manage', 'user_delete' => 'users.manage',
    'inbox_status' => 'inbox.manage', 'inbox_settings_save' => 'inbox.manage', 'inbox_test' => 'inbox.manage', 'inbox_run' => 'inbox.manage', 'not_a_cv' => 'inbox.manage',
    'employee' => 'employees.view', 'employee_save' => 'employees.edit', 'employee_delete' => 'employees.delete',
    'employees_import' => 'employees.import', 'link_fetch' => 'employees.import',
    'review_save' => 'reviews.manage', 'review_delete' => 'employees.delete',
    'storage_stats' => ['storage.manage', 'system'], 'archive_list' => 'storage.manage', 'archive_confirm' => 'storage.manage',
    'employee_pay_save' => 'pay.manage', 'employee_bank_reveal' => 'pay.manage', 'payrun' => 'pay.view', 'payrun_base' => 'pay.manage',
    'pay_item_save' => 'pay.manage', 'pay_item_delete' => 'pay.manage', 'payrun_mark' => 'pay.manage', 'payrun_bank' => 'pay.manage',
    'payrun_export' => 'pay.manage', 'schedule_save' => 'pay.manage',
    'monthly_reports' => 'reports.monthly', 'monthly_report' => 'reports.monthly', 'monthly_report_generate' => 'reports.monthly',
    'apply_settings_save' => 'settings.business', 'settings_save' => 'settings.business',
    'tasks_run' => ['system', 'pay.manage'], 'audit' => ['audit.view', 'audit.system'],
    'system' => 'system', 'system_action' => 'system',
];
if (isset($ROUTE_PERMS[$route])) need($user, $ROUTE_PERMS[$route]);

$CAND_INTS = ['id', 'store_id', 'vacancy_id', 'consent_given', 'rating', 'purged', 'commute_minutes', 'transport_cost', 'possible_hire', 'pool_consent'];
$VAC_INTS = ['id', 'store_id', 'salary', 'weekends'];
$EMP_INTS = ['id', 'store_id', 'candidate_id'];
$STORE_INTS = ['id', 'active'];

/** Loads a candidate and checks the user may see its store. */
function candidate_for(array $u, int $id): array
{
    $c = row('SELECT * FROM candidates WHERE id = ?', [$id]);
    if (!$c) fail('Candidate not found', 404);
    require_store($u, $c['store_id']);
    return $c;
}

function active_store(int $id): array
{
    $s = row('SELECT * FROM stores WHERE id = ?', [$id]);
    if (!$s) fail('Unknown store');
    if (!(int)$s['active']) fail('That store is archived — restore it first');
    return $s;
}

function delete_candidate_files(int $candidateId): void
{
    foreach (rows('SELECT stored_name FROM documents WHERE candidate_id = ?', [$candidateId]) as $d) {
        @unlink(storage_dir() . '/' . $d['stored_name']);
    }
}

function delete_candidate_completely(int $id): void
{
    delete_candidate_files($id);
    $pdo = db();
    $pdo->beginTransaction();
    q('DELETE FROM documents WHERE candidate_id = ?', [$id]);
    q('DELETE FROM checks WHERE candidate_id = ?', [$id]);
    q('DELETE FROM activity WHERE candidate_id = ?', [$id]);
    q('UPDATE employees SET candidate_id = NULL WHERE candidate_id = ?', [$id]);
    q('UPDATE inbox_items SET candidate_id = NULL WHERE candidate_id = ?', [$id]);
    q('DELETE FROM candidates WHERE id = ?', [$id]);
    $pdo->commit();
}

const REVIEW_CRITERIA = ['attendance', 'customer_service', 'sales', 'accuracy', 'procedures', 'teamwork'];
const EMP_STATUS = ['probation', 'active', 'notice', 'left'];

function employee_for(array $u, int $id): array
{
    $e = row('SELECT * FROM employees WHERE id = ?', [$id]);
    if (!$e) fail('Employee not found', 404);
    require_store($u, $e['store_id']);
    return $e;
}

/**
 * Validates employee fields (form and Excel import). With $strict a missing name stops the
 * request; for imports it returns null so that row can be reported and skipped.
 */
function employee_fields(array $b, bool $strict = true): ?array
{
    $date = fn($v) => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($v ?? '')) ? $v : null;
    $f = [
        'store_id' => (int)($b['store_id'] ?? 0),
        'employee_no' => str($b['employee_no'] ?? '', 40),
        'first_name' => str($b['first_name'] ?? '', 100),
        'last_name' => str($b['last_name'] ?? '', 100),
        'id_number' => str(preg_replace('/\s+/', '', (string)($b['id_number'] ?? '')), 40),
        'phone' => str($b['phone'] ?? '', 40),
        'email' => strtolower(str($b['email'] ?? '', 190)),
        'position' => str($b['position'] ?? '', 120),
        'start_date' => $date($b['start_date'] ?? null),
        'end_date' => $date($b['end_date'] ?? null),
        'status' => one_of(strtolower((string)($b['status'] ?? 'active')), EMP_STATUS) ?: 'active',
        'home_area' => str($b['home_area'] ?? '', 120),
        'transport' => one_of($b['transport'] ?? '', TRANSPORT),
        'notes' => str($b['notes'] ?? '', 5000),
    ];
    if ($f['first_name'] === '' || $f['last_name'] === '') {
        if ($strict) fail('First and last name are required');
        return null;
    }
    if ($f['email'] !== '' && !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) $f['email'] = '';
    if ($f['end_date'] && $f['end_date'] <= date('Y-m-d')) $f['status'] = 'left';
    return $f;
}

/** Employee for the browser: never the encrypted account number; pay and bank only with pay access, HR notes only for editors. */
function employee_out(array $e, array $u): array
{
    unset($e['account_no_enc']);
    foreach (['run_amount', 'paid_at', 'reference', 'run_note'] as $k) unset($e[$k]);
    if (!can($u, 'pay.view')) {
        foreach (['pay_type', 'pay_rate', 'bank_name', 'account_holder', 'account_last4', 'branch_code', 'account_type'] as $k) unset($e[$k]);
    }
    if (!can($u, 'employees.edit')) unset($e['notes']);
    return ints($e, ['id', 'store_id', 'candidate_id', 'pay_rate']);
}

/**
 * Downloads a spreadsheet the owner shared by link (Google Sheets, OneDrive, SharePoint, Dropbox).
 * Only these hosts are contacted, also after redirects, so the server cannot be pointed elsewhere.
 */
function fetch_shared_sheet(string $url): array
{
    $url = trim($url);
    if (!preg_match('#^https://#i', $url)) fail('Paste the full link, starting with https://');
    $host = strtolower((string)parse_url($url, PHP_URL_HOST));
    $name = 'linked-sheet.xlsx';
    if ($host === 'docs.google.com' && preg_match('#/spreadsheets/d/([\w-]+)#', $url, $m)) {
        $gid = preg_match('/[#&?]gid=(\d+)/', $url, $g) ? '&gid=' . $g[1] : '';
        $url = "https://docs.google.com/spreadsheets/d/{$m[1]}/export?format=xlsx$gid";
        $name = 'google-sheet.xlsx';
    } elseif ($host === '1drv.ms' || $host === 'onedrive.live.com') {
        $url = 'https://api.onedrive.com/v1.0/shares/u!' . rtrim(strtr(base64_encode($url), '+/', '-_'), '=') . '/root/content';
        $name = 'onedrive.xlsx';
    } elseif (str_ends_with($host, '.sharepoint.com')) {
        $url .= (str_contains($url, '?') ? '&' : '?') . 'download=1';
        $name = 'sharepoint.xlsx';
    } elseif (str_ends_with($host, 'dropbox.com')) {
        $url = preg_replace('/([?&])dl=0/', '$1dl=1', $url);
        if (!str_contains($url, 'dl=1')) $url .= (str_contains($url, '?') ? '&' : '?') . 'dl=1';
        $name = 'dropbox.xlsx';
    } else {
        fail('Use a share link from Google Sheets, OneDrive, SharePoint or Dropbox');
    }
    $allowed = '/(^|\.)(docs\.google\.com|googleusercontent\.com|sharepoint\.com|onedrive\.com|onedrive\.live\.com|1drv\.com|1drv\.ms|livefilestore\.com|dropbox\.com|dropboxusercontent\.com)$/';
    for ($hop = 0; $hop < 6; $hop++) {
        $h = strtolower((string)parse_url($url, PHP_URL_HOST));
        if (!preg_match($allowed, $h)) fail('That link redirected somewhere unexpected');
        $ctx = stream_context_create(['http' => ['follow_location' => 0, 'timeout' => 25, 'ignore_errors' => true, 'header' => "User-Agent: RecruitmentDesk/1.0\r\n"]]);
        $fp = @fopen($url, 'rb', false, $ctx);
        if (!$fp) fail('Could not reach that link. Check it is shared as “Anyone with the link can view”.');
        $headers = stream_get_meta_data($fp)['wrapper_data'] ?? [];
        $status = 0; $location = '';
        foreach ($headers as $line) {
            if (preg_match('#^HTTP/\S+ (\d{3})#', $line, $m)) { $status = (int)$m[1]; $location = ''; }
            elseif (stripos($line, 'Location:') === 0) $location = trim(substr($line, 9));
            elseif (preg_match('/filename\*?=(?:UTF-8\'\')?"?([^";]+)/i', $line, $fm)) $name = rawurldecode($fm[1]);
        }
        if ($status >= 300 && $status < 400 && $location !== '') {
            fclose($fp);
            $url = str_starts_with($location, 'http') ? $location : 'https://' . $h . '/' . ltrim($location, '/');
            continue;
        }
        if ($status !== 200) { fclose($fp); fail('The link did not allow downloading (status ' . $status . '). Share it as “Anyone with the link can view”.'); }
        $data = '';
        while (!feof($fp)) {
            $data .= fread($fp, 65536);
            if (strlen($data) > 15 * 1024 * 1024) { fclose($fp); fail('That spreadsheet is larger than 15 MB'); }
        }
        fclose($fp);
        $isZip = str_starts_with($data, "PK\x03\x04");
        if (!$isZip && preg_match('/<html/i', substr($data, 0, 500))) fail('The link opened a sign-in page instead of the file. Share it as “Anyone with the link can view”.');
        if (!$isZip) $name = preg_replace('/\.xlsx$/', '.csv', $name);
        return ['name' => $name, 'data' => base64_encode($data)];
    }
    fail('Too many redirects');
}

/** Store filter for list queries: all stores, or only the store(s) this login is given. */
function scope(array $u, string $col = 'store_id'): array
{
    $ids = store_ids($u);
    if ($ids === null) return ['1 = 1', []];
    if (!$ids) return ['1 = 0', []];
    return ["$col IN (" . implode(', ', array_fill(0, count($ids), '?')) . ')', $ids];
}

function admin_count(): int
{
    return (int)row("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1")['n'];
}

/** Logins with their stores (area managers can have several). */
function users_list(): array
{
    $links = [];
    foreach (rows('SELECT user_id, store_id FROM user_stores') as $l) $links[(int)$l['user_id']][] = (int)$l['store_id'];
    return array_map(
        fn($r) => ints($r, ['id', 'store_id', 'active']) + ['stores' => $links[(int)$r['id']] ?? []],
        rows('SELECT id, name, email, role, store_id, active, created_at FROM users ORDER BY name')
    );
}

switch ($route) {
    // ---------------------------------------------------------------- read
    case 'bootstrap':
        tasks_fallback(); // reminders still go out if the cron job is not running
        // Each list is only sent when the role may see it, so nothing private reaches the browser.
        [$w, $a] = scope($user);
        [$ws, $as] = scope($user, 'id');
        $ids = store_ids($user);
        // Calendar: the owner sees every event; others their own plus their store(s); IT support only their own.
        if (is_owner($user)) [$evW, $evA] = ['1 = 1', []];
        elseif ($ids) [$evW, $evA] = ['store_id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ')', $ids];
        else [$evW, $evA] = ['1 = 0', []];
        $seeCands = can($user, 'candidates.view');
        $out = [
            'stores' => array_map(fn($r) => ints($r, $STORE_INTS), rows("SELECT * FROM stores WHERE $ws ORDER BY active DESC, name", $as)),
            'vacancies' => $seeCands || can($user, 'vacancies.manage')
                ? array_map(fn($r) => ints($r, $VAC_INTS), rows("SELECT * FROM vacancies WHERE $w ORDER BY created_at DESC", $a)) : [],
            'candidates' => $seeCands ? array_map(fn($r) => ints($r, $CAND_INTS), rows("SELECT * FROM candidates WHERE $w ORDER BY updated_at DESC", $a)) : [],
            'checks' => $seeCands ? array_map(
                fn($r) => ints($r, ['id', 'candidate_id', 'checked_by']),
                rows("SELECT k.* FROM checks k JOIN candidates c ON c.id = k.candidate_id WHERE " . str_replace('store_id', 'c.store_id', $w), $a)
            ) : [],
            'settings' => [
                'retention_months' => (int)setting('retention_months', 12),
                'review_cycle_months' => (int)setting('review_cycle_months', 6),
                'storage_allowance_gb' => (float)setting('storage_allowance_gb', 10),
                'storage_threshold' => (int)setting('storage_threshold', 50),
            ],
            'employees' => can($user, 'employees.view') ? array_map(fn($r) => employee_out($r, $user), rows("SELECT * FROM employees WHERE $w ORDER BY last_name, first_name", $a)) : [],
            'events' => array_map(fn($r) => ints($r, ['id', 'user_id', 'all_day', 'store_id', 'candidate_id', 'employee_id']), rows(
                "SELECT * FROM events WHERE starts_at >= ? AND (user_id = ? OR $evW) ORDER BY starts_at",
                [date('Y-m-d', strtotime('-120 days')), $user['id'], ...$evA]
            )),
            'notebook' => array_map(fn($r) => ints($r, ['id', 'user_id', 'pinned']), rows('SELECT * FROM notebook WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC', [$user['id']])),
            'prefs' => json_decode((string)(row('SELECT prefs FROM user_prefs WHERE user_id = ?', [$user['id']])['prefs'] ?? '{}'), true) ?: new stdClass(),
            'notifications' => array_map(fn($r) => ints($r, ['id']), rows(
                'SELECT id, kind, title, body, link, created_at, read_at FROM notifications WHERE ' . (is_owner($user) ? '(user_id IS NULL OR user_id = ?)' : 'user_id = ?') . ' ORDER BY id DESC LIMIT 30', [$user['id']]
            )),
            'schedule' => can($user, 'pay.manage') ? task_settings() + ['tasks_last_run' => setting('tasks_last_run', '')] : null,
            'apply' => ['enabled' => setting('apply_enabled', '1') === '1', 'jobboards' => setting('inbox_jobboards', '1') === '1'],
            'reviews' => can($user, 'reviews.view') ? array_map(
                fn($r) => ints($r, ['id', 'employee_id']),
                rows('SELECT r.id, r.employee_id, r.review_date, r.review_type, r.overall, r.next_review FROM reviews r JOIN employees e ON e.id = r.employee_id WHERE '
                    . str_replace('store_id', 'e.store_id', $w) . ' ORDER BY r.review_date DESC', $a)
            ) : [],
            'users' => can($user, 'users.manage') ? users_list() : [],
        ];
        if (can($user, 'inbox.manage')) {
            $s = [];
            foreach (rows("SELECT name, value FROM settings WHERE name IN ('inbox_enabled', 'inbox_last_run', 'inbox_last_result', 'inbox_user')") as $r) $s[$r['name']] = $r['value'];
            $out['inbox'] = [
                'enabled' => ($s['inbox_enabled'] ?? '0') === '1', 'mailbox' => $s['inbox_user'] ?? '', 'last_run' => $s['inbox_last_run'] ?? '',
                'last_result' => !empty($s['inbox_last_result']) ? json_decode($s['inbox_last_result'], true) : null,
            ];
        }
        json($out);

    case 'candidate':
        $id = (int)($_GET['id'] ?? 0);
        $c = candidate_for($user, $id);
        json([
            'candidate' => ints($c, $CAND_INTS),
            'documents' => array_map(
                fn($r) => ints($r, ['id', 'candidate_id', 'size']),
                rows('SELECT id, candidate_id, kind, original_name, mime, size, sha256, uploaded_at, archived_at FROM documents WHERE candidate_id = ? ORDER BY uploaded_at DESC', [$id])
            ),
            'checks' => array_map(fn($r) => ints($r, ['id', 'candidate_id', 'checked_by']), rows('SELECT * FROM checks WHERE candidate_id = ?', [$id])),
            'activity' => array_map(
                fn($r) => ints($r, ['id', 'candidate_id']),
                rows('SELECT a.id, a.candidate_id, a.action, a.detail, a.created_at, u.name AS user_name
                      FROM activity a LEFT JOIN users u ON u.id = a.user_id
                      WHERE a.candidate_id = ? ORDER BY a.id DESC', [$id])
            ),
        ]);

    // ---------------------------------------------------------- candidates
    case 'candidate_save':
        $b = body();
        $f = [
            'store_id' => (int)($b['store_id'] ?? 0),
            'vacancy_id' => !empty($b['vacancy_id']) ? (int)$b['vacancy_id'] : null,
            'first_name' => str($b['first_name'] ?? '', 100),
            'last_name' => str($b['last_name'] ?? '', 100),
            'email' => strtolower(str($b['email'] ?? '', 190)),
            'phone' => str($b['phone'] ?? '', 40),
            'id_type' => ($b['id_type'] ?? '') === 'passport' ? 'passport' : 'sa_id',
            'id_number' => str(preg_replace('/\s+/', '', (string)($b['id_number'] ?? '')), 40),
            'nationality' => str($b['nationality'] ?? '', 80),
            'source' => str($b['source'] ?? '', 80),
            'source_detail' => str($b['source_detail'] ?? ''),
            'consent_given' => !empty($b['consent_given']) ? 1 : 0,
            'consent_method' => str($b['consent_method'] ?? '', 60),
            'consent_date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['consent_date'] ?? '')) ? $b['consent_date'] : null,
            'rating' => max(0, min(5, (int)($b['rating'] ?? 0))),
            'summary' => str($b['summary'] ?? '', 5000),
            // Logistics: suburb/area only (not a street address) — enough to plan travel, less personal data to hold.
            'home_area' => str($b['home_area'] ?? '', 120),
            'transport' => one_of($b['transport'] ?? '', TRANSPORT),
            'commute_minutes' => isset($b['commute_minutes']) && $b['commute_minutes'] !== '' ? max(0, min(600, (int)$b['commute_minutes'])) : null,
            'transport_cost' => isset($b['transport_cost']) && $b['transport_cost'] !== '' ? max(0, min(100000, (int)$b['transport_cost'])) : null,
            'licence' => one_of($b['licence'] ?? '', LICENCES),
            'availability' => one_of($b['availability'] ?? '', AVAILABILITY),
            'late_shift_ok' => one_of($b['late_shift_ok'] ?? '', LATE_OK),
            'other_stores' => implode(',', array_filter(array_map('intval', (array)($b['other_stores'] ?? [])))),
            // Talent pool ("possible hire"): kept for future roles, with the person's OK to keep the CV that long.
            'possible_hire' => !empty($b['possible_hire']) ? 1 : 0,
            'pool_consent' => !empty($b['possible_hire']) && !empty($b['pool_consent']) ? 1 : 0,
            'pool_until' => !empty($b['possible_hire']) ? (preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['pool_until'] ?? '')) ? $b['pool_until'] : date('Y-m-d', strtotime('+12 months'))) : null,
            'pool_note' => !empty($b['possible_hire']) ? str($b['pool_note'] ?? '', 255) : '',
        ];
        if ($f['first_name'] === '' || $f['last_name'] === '') fail('First and last name are required');
        if (!$f['consent_given']) fail('POPIA consent must be recorded before saving personal information');
        if ($f['source'] === '') fail('Record where this CV came from');
        require_store($user, $f['store_id']);
        active_store($f['store_id']);
        if ($f['vacancy_id']) {
            $v = row('SELECT store_id FROM vacancies WHERE id = ?', [$f['vacancy_id']]);
            if (!$v || (int)$v['store_id'] !== $f['store_id']) fail('That vacancy belongs to a different store');
        }
        if ($f['email'] !== '' && !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) fail('Email address looks wrong');
        if ($f['phone'] !== '' && !preg_match('/^[+\d][\d\s()-]{8,}$/', $f['phone'])) fail('Phone number looks wrong');

        if (!empty($b['id'])) {
            $id = (int)$b['id'];
            $old = candidate_for($user, $id);
            if ((int)$old['purged']) fail('This record has been purged');
            $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
            q("UPDATE candidates SET $sets, updated_at = ? WHERE id = ?", [...array_values($f), now(), $id]);
            $changed = array_keys(array_filter($f, fn($v, $k) => (string)$v !== (string)$old[$k], ARRAY_FILTER_USE_BOTH));
            audit($id, 'updated', $changed ? 'Changed: ' . implode(', ', $changed) : 'Saved without changes');
        } else {
            $f['stage'] = 'applied';
            $f['created_at'] = $f['updated_at'] = $f['stage_changed_at'] = now();
            q('INSERT INTO candidates (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
            $id = (int)db()->lastInsertId();
            audit($id, 'created', "Candidate added (source: {$f['source']}; consent: {$f['consent_method']})");
            if ($f['possible_hire']) audit($id, 'pool', "Saved as possible hire until {$f['pool_until']}" . ($f['pool_consent'] ? ' (candidate agreed)' : ' (consent not yet recorded)'));
        }
        json(['candidate' => ints(candidate_for($user, $id), $CAND_INTS)]);

    case 'stage':
        $b = body();
        $id = (int)($b['id'] ?? 0);
        $c = candidate_for($user, $id);
        if ((int)$c['purged']) fail('This record has been purged');
        $stage = (string)($b['stage'] ?? '');
        if (!in_array($stage, STAGES, true)) fail('Unknown stage');
        $note = str($b['note'] ?? '', 1000);
        if ($stage === 'rejected' && $note === '') fail('Give a job-related reason for not continuing');
        // Dates feed the analytics (time to hire, time to close).
        $t = now();
        q(
            'UPDATE candidates SET stage = ?, updated_at = ?, stage_changed_at = ?, hired_at = ?, closed_at = ?, close_reason = ? WHERE id = ?',
            [
                $stage, $t, $t,
                $stage === 'hired' ? $t : ($c['stage'] === 'hired' ? null : $c['hired_at']),
                in_array($stage, CLOSED_STAGES, true) ? $t : null,
                in_array($stage, CLOSED_STAGES, true) ? mb_substr($note, 0, 255) : '',
                $id,
            ]
        );
        audit($id, 'stage', "{$c['stage']} → $stage" . ($note !== '' ? " — $note" : ''));
        if ($stage === 'hired' && !row('SELECT id FROM employees WHERE candidate_id = ?', [$id])) {
            // A hire becomes an employee record automatically, on probation, so reviews can start.
            $vac = $c['vacancy_id'] ? row('SELECT title FROM vacancies WHERE id = ?', [$c['vacancy_id']]) : null;
            q("INSERT INTO employees (store_id, candidate_id, first_name, last_name, id_number, phone, email, position, start_date, status, home_area, transport, notes, source, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'probation', ?, ?, '', 'hired', ?, ?)",
                [$c['store_id'], $id, $c['first_name'], $c['last_name'], $c['id_number'], $c['phone'], $c['email'], $vac['title'] ?? '', date('Y-m-d'), $c['home_area'], $c['transport'], now(), now()]);
            audit($id, 'employee', 'Employee record created from hire');
        }
        json(['candidate' => ints(candidate_for($user, $id), $CAND_INTS)]);

    case 'possible_hire':
        // Quick toggle from the candidate page.
        $b = body();
        $id = (int)($b['id'] ?? 0);
        $c = candidate_for($user, $id);
        if ((int)$c['purged']) fail('This record has been purged');
        $on = !empty($b['on']);
        $until = $on ? (preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['pool_until'] ?? '')) ? $b['pool_until'] : date('Y-m-d', strtotime('+' . max(1, min(24, (int)($b['months'] ?? 12))) . ' months'))) : null;
        q('UPDATE candidates SET possible_hire = ?, pool_consent = ?, pool_until = ?, pool_note = ?, updated_at = ? WHERE id = ?',
            [$on ? 1 : 0, $on && !empty($b['pool_consent']) ? 1 : 0, $until, $on ? str($b['pool_note'] ?? '', 255) : '', now(), $id]);
        audit($id, 'pool', $on ? 'Saved as possible hire until ' . $until . (!empty($b['pool_consent']) ? ' (candidate agreed)' : ' (consent not yet recorded)') . (($b['pool_note'] ?? '') !== '' ? ' — ' . str($b['pool_note'], 255) : '') : 'Removed from possible hires');
        json(['candidate' => ints(candidate_for($user, $id), $CAND_INTS)]);

    case 'candidate_delete':
        // For records entered by mistake. Removes everything; only a one-line audit entry remains.
        confirm_password($user);
        $id = (int)(body()['id'] ?? 0);
        candidate_for($user, $id);
        delete_candidate_completely($id);
        audit(null, 'candidate_delete', "Candidate #$id deleted completely");
        json(['ok' => true]);

    case 'purge':
        confirm_password($user);
        $id = (int)(body()['id'] ?? 0);
        $c = candidate_for($user, $id);
        if (!in_array($c['stage'], CLOSED_STAGES, true)) fail('Only unsuccessful or withdrawn candidates can be purged');
        delete_candidate_files($id);
        $pdo = db();
        $pdo->beginTransaction();
        q('DELETE FROM documents WHERE candidate_id = ?', [$id]);
        q("UPDATE checks SET notes = '' WHERE candidate_id = ?", [$id]);
        q('DELETE FROM activity WHERE candidate_id = ?', [$id]);
        q("UPDATE candidates SET first_name = '', last_name = '', email = '', phone = '', id_number = '', nationality = '',
             source_detail = '', summary = '', possible_hire = 0, pool_consent = 0, pool_until = NULL, pool_note = '', purged = 1, updated_at = ? WHERE id = ?", [now(), $id]);
        $pdo->commit();
        audit($id, 'purge', 'Personal information deleted (POPIA retention)');
        json(['ok' => true]);

    case 'export':
        $id = (int)($_GET['id'] ?? 0);
        $c = candidate_for($user, $id);
        audit($id, 'export', 'Data subject export downloaded');
        $data = [
            'exported_at' => now(),
            'candidate' => $c,
            'checks' => rows('SELECT check_key, status, notes, checked_at FROM checks WHERE candidate_id = ?', [$id]),
            'documents' => rows('SELECT kind, original_name, size, sha256, uploaded_at FROM documents WHERE candidate_id = ?', [$id]),
            'activity' => rows('SELECT action, detail, created_at FROM activity WHERE candidate_id = ? ORDER BY id', [$id]),
        ];
        header('Content-Type: application/json; charset=utf-8');
        header("Content-Disposition: attachment; filename=\"candidate-$id-export.json\"");
        echo json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;

    // ------------------------------------------------------ checks & notes
    case 'check':
        $b = body();
        $cid = (int)($b['candidate_id'] ?? 0);
        $c = candidate_for($user, $cid);
        if ((int)$c['purged']) fail('This record has been purged');
        $key = (string)($b['check_key'] ?? '');
        $status = (string)($b['status'] ?? '');
        if (!in_array($key, CHECK_KEYS, true) || !in_array($status, CHECK_STATUSES, true)) fail('Invalid check');
        $notes = str($b['notes'] ?? '', 2000);
        $existing = row('SELECT id FROM checks WHERE candidate_id = ? AND check_key = ?', [$cid, $key]);
        if ($existing) {
            q('UPDATE checks SET status = ?, notes = ?, checked_by = ?, checked_at = ? WHERE id = ?', [$status, $notes, $user['id'], now(), $existing['id']]);
        } else {
            q('INSERT INTO checks (candidate_id, check_key, status, notes, checked_by, checked_at) VALUES (?, ?, ?, ?, ?, ?)', [$cid, $key, $status, $notes, $user['id'], now()]);
        }
        touch_candidate($cid);
        audit($cid, 'check', "$key: $status" . ($notes !== '' ? " — $notes" : ''));
        json(['ok' => true]);

    case 'note':
        // Notes are append-only on purpose: they are part of the audit trail.
        $b = body();
        $cid = (int)($b['candidate_id'] ?? 0);
        $c = candidate_for($user, $cid);
        if ((int)$c['purged']) fail('This record has been purged');
        $text = str($b['text'] ?? '', 2000);
        if ($text === '') fail('Note is empty');
        touch_candidate($cid);
        audit($cid, 'note', $text);
        json(['ok' => true]);

    // ----------------------------------------------------------- documents
    case 'upload':
        $cid = (int)($_POST['candidate_id'] ?? 0);
        $c = candidate_for($user, $cid);
        if ((int)$c['purged']) fail('This record has been purged');
        $kind = (string)($_POST['kind'] ?? 'other');
        if (!in_array($kind, DOC_KINDS, true)) $kind = 'other';
        $file = $_FILES['file'] ?? null;
        if (!$file || $file['error'] !== UPLOAD_ERR_OK) fail('Upload failed — the file may be too large');
        $max = (int)(config()['max_upload_mb'] ?? 8) * 1024 * 1024;
        if ($file['size'] > $max) fail('File is larger than ' . config()['max_upload_mb'] . ' MB');
        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        if (!isset(UPLOAD_TYPES[$ext])) fail('Only PDF, Word, JPG or PNG files are allowed');
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: 'application/octet-stream';
        if (!in_array($mime, UPLOAD_TYPES[$ext], true)) fail('File content does not match its extension');
        $stored = bin2hex(random_bytes(20)) . '.bin';
        $hash = hash_file('sha256', $file['tmp_name']);
        if (!move_uploaded_file($file['tmp_name'], storage_dir() . '/' . $stored)) fail('Could not save file', 500);
        $name = str(preg_replace('/[^\w .()\-]+/u', '_', basename($file['name'])), 200);
        q(
            'INSERT INTO documents (candidate_id, kind, original_name, stored_name, mime, size, sha256, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$cid, $kind, $name, $stored, $mime, (int)$file['size'], $hash, $user['id'], now()]
        );
        touch_candidate($cid);
        audit($cid, 'upload', "$kind: $name (sha256 " . substr($hash, 0, 16) . ')');
        json(['ok' => true]);

    case 'doc':
        $d = row('SELECT * FROM documents WHERE id = ?', [(int)($_GET['id'] ?? 0)]);
        if (!$d) fail('File not found', 404);
        candidate_for($user, (int)$d['candidate_id']);
        if ($d['archived_at']) fail('This file was archived to the owner laptop on ' . substr($d['archived_at'], 0, 10) . ' and removed from the server', 410);
        $path = storage_dir() . '/' . $d['stored_name'];
        if (!is_file($path)) fail('File missing from storage', 404);
        audit((int)$d['candidate_id'], 'view', "Opened {$d['original_name']}");
        $inline = in_array($d['mime'], ['application/pdf', 'image/jpeg', 'image/png'], true);
        header('Content-Type: ' . $d['mime']);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . addcslashes($d['original_name'], '"\\') . '"');
        header("Content-Security-Policy: sandbox; default-src 'none'; img-src 'self'; object-src 'self'");
        header('Cache-Control: private, no-store');
        readfile($path);
        exit;

    case 'doc_delete':
        $d = row('SELECT * FROM documents WHERE id = ?', [(int)(body()['id'] ?? 0)]);
        if (!$d) fail('File not found', 404);
        candidate_for($user, (int)$d['candidate_id']);
        @unlink(storage_dir() . '/' . $d['stored_name']);
        q('DELETE FROM documents WHERE id = ?', [$d['id']]);
        audit((int)$d['candidate_id'], 'doc_delete', $d['original_name'] . ' (sha256 ' . substr($d['sha256'], 0, 16) . ')');
        json(['ok' => true]);

    // ----------------------------------------------------------- vacancies
    case 'vacancy_save':
        $b = body();
        $f = [
            'store_id' => (int)($b['store_id'] ?? 0),
            'title' => str($b['title'] ?? '', 160),
            'employment_type' => str($b['employment_type'] ?? 'Full-time', 60),
            'status' => in_array($b['status'] ?? '', ['open', 'draft', 'closed'], true) ? $b['status'] : 'open',
            'closing_date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['closing_date'] ?? '')) ? $b['closing_date'] : null,
            'description' => str($b['description'] ?? '', 5000),
            'salary' => isset($b['salary']) && $b['salary'] !== '' && $b['salary'] !== null ? max(0, min(1000000, (int)$b['salary'])) : null,
            'shift_start' => preg_match('/^\d{2}:\d{2}$/', (string)($b['shift_start'] ?? '')) ? $b['shift_start'] : '',
            'shift_end' => preg_match('/^\d{2}:\d{2}$/', (string)($b['shift_end'] ?? '')) ? $b['shift_end'] : '',
            'weekends' => !empty($b['weekends']) ? 1 : 0,
            'licence_required' => one_of($b['licence_required'] ?? '', LICENCES),
        ];
        if ($f['title'] === '') fail('Job title is required');
        require_store($user, $f['store_id']);
        active_store($f['store_id']);
        if (!empty($b['id'])) {
            $id = (int)$b['id'];
            $old = row('SELECT * FROM vacancies WHERE id = ?', [$id]);
            if (!$old) fail('Vacancy not found', 404);
            require_store($user, $old['store_id']);
            if ((int)$old['store_id'] !== $f['store_id'] && row('SELECT id FROM candidates WHERE vacancy_id = ? LIMIT 1', [$id])) {
                fail('Candidates have applied for this role, so it cannot move to another store');
            }
            $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
            q("UPDATE vacancies SET $sets WHERE id = ?", [...array_values($f), $id]);
            audit(null, 'vacancy', "Updated vacancy #$id: {$f['title']} ({$f['status']})");
        } else {
            $f['created_at'] = now();
            q('INSERT INTO vacancies (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
            audit(null, 'vacancy', "New vacancy: {$f['title']}");
        }
        json(['ok' => true]);

    case 'vacancy_delete':
        $id = (int)(body()['id'] ?? 0);
        $v = row('SELECT * FROM vacancies WHERE id = ?', [$id]);
        if (!$v) fail('Vacancy not found', 404);
        require_store($user, $v['store_id']);
        $n = (int)row('SELECT COUNT(*) AS n FROM candidates WHERE vacancy_id = ?', [$id])['n'];
        if ($n > 0) fail("$n candidate(s) applied for this role — set it to Closed instead so their history stays intact");
        q('DELETE FROM vacancies WHERE id = ?', [$id]);
        audit(null, 'vacancy_delete', "Deleted vacancy: {$v['title']}");
        json(['ok' => true]);

    // -------------------------------------------------------------- stores
    case 'store_save':
        $b = body();
        $f = [
            'name' => str($b['name'] ?? '', 120),
            'phone' => str($b['phone'] ?? '', 40),
            'email' => strtolower(str($b['email'] ?? '', 190)),
            'address' => str($b['address'] ?? ''),
        ];
        if (mb_strlen($f['name']) < 2) fail('Store name is required');
        if ($f['email'] !== '' && !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) fail('Store email looks wrong');
        $id = (int)($b['id'] ?? 0);
        $dup = row('SELECT id FROM stores WHERE LOWER(name) = LOWER(?) AND id <> ?', [$f['name'], $id]);
        if ($dup) fail('A store with that name already exists');
        if ($id) {
            if (!row('SELECT id FROM stores WHERE id = ?', [$id])) fail('Store not found', 404);
            q('UPDATE stores SET name = ?, phone = ?, email = ?, address = ? WHERE id = ?', [...array_values($f), $id]);
            audit(null, 'store', "Updated store: {$f['name']}");
        } else {
            $slug = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($f['name'])), '-') ?: 'store';
            $base = $slug; $i = 2;
            while (row('SELECT id FROM stores WHERE slug = ?', [$slug])) $slug = $base . '-' . $i++;
            q('INSERT INTO stores (slug, name, phone, email, address, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', [$slug, ...array_values($f), now()]);
            audit(null, 'store', "Added store: {$f['name']}");
        }
        json(['ok' => true]);

    case 'store_active':
        // Archive hides a store from pickers and blocks new candidates/vacancies, but keeps its history.
        $b = body();
        $id = (int)($b['id'] ?? 0);
        $s = row('SELECT * FROM stores WHERE id = ?', [$id]);
        if (!$s) fail('Store not found', 404);
        $active = !empty($b['active']) ? 1 : 0;
        if (!$active && (int)row('SELECT COUNT(*) AS n FROM stores WHERE active = 1 AND id <> ?', [$id])['n'] === 0) {
            fail('You need at least one active store');
        }
        if (!$active) {
            $mgr = (int)row('SELECT COUNT(*) AS n FROM users WHERE store_id = ? AND active = 1', [$id])['n'];
            if ($mgr) fail("$mgr manager login(s) belong to this store — move or disable them first");
        }
        q('UPDATE stores SET active = ? WHERE id = ?', [$active, $id]);
        if (!$active) q("UPDATE vacancies SET status = 'closed' WHERE store_id = ? AND status <> 'closed'", [$id]);
        audit(null, 'store', ($active ? 'Restored' : 'Archived') . " store: {$s['name']}");
        json(['ok' => true]);

    case 'store_delete':
        // Hard delete only for an empty store (e.g. added by mistake). Otherwise archive.
        confirm_password($user);
        $id = (int)(body()['id'] ?? 0);
        $s = row('SELECT * FROM stores WHERE id = ?', [$id]);
        if (!$s) fail('Store not found', 404);
        $c = (int)row('SELECT COUNT(*) AS n FROM candidates WHERE store_id = ?', [$id])['n'];
        $v = (int)row('SELECT COUNT(*) AS n FROM vacancies WHERE store_id = ?', [$id])['n'];
        $u = (int)row('SELECT COUNT(*) AS n FROM users WHERE store_id = ?', [$id])['n'];
        if ($c || $v || $u) fail("This store still has $c candidate(s), $v vacancy(ies) and $u login(s). Archive it instead — that keeps the records you may legally need.");
        if ((int)row('SELECT COUNT(*) AS n FROM stores WHERE id <> ?', [$id])['n'] === 0) fail('You cannot delete the only store');
        q('DELETE FROM stores WHERE id = ?', [$id]);
        audit(null, 'store_delete', "Deleted store: {$s['name']}");
        json(['ok' => true]);

    // --------------------------------------------------------------- users
    case 'user_save':
        $b = body();
        $id = (int)($b['id'] ?? 0);
        $role = one_of($b['role'] ?? '', ROLES) ?: 'manager';
        $f = [
            'name' => str($b['name'] ?? '', 120),
            'email' => strtolower(str($b['email'] ?? '', 190)),
            'role' => $role,
            'store_id' => in_array($role, ['manager', 'assistant'], true) && !empty($b['store_id']) ? (int)$b['store_id'] : null,
        ];
        $stores = $role === 'area_manager' ? array_values(array_unique(array_filter(array_map('intval', (array)($b['stores'] ?? []))))) : [];
        if ($f['name'] === '' || !filter_var($f['email'], FILTER_VALIDATE_EMAIL)) fail('Enter a name and a valid email');
        $old = $id ? row('SELECT * FROM users WHERE id = ?', [$id]) : null;
        if ($id && !$old) fail('User not found', 404);
        // Only IT support can add an admin, or change an existing admin login.
        if (($role === 'admin' || ($old && $old['role'] === 'admin')) && $user['role'] !== 'admin') fail('Only IT support (an admin) can add or change an admin login', 403);
        if ($old && (int)$old['id'] === $user['id'] && $role !== $user['role']) fail('You cannot change your own role');
        if (in_array($role, ['manager', 'assistant'], true)) {
            if (!$f['store_id']) fail('Choose the store this person works at');
            active_store($f['store_id']);
        }
        if ($role === 'area_manager') {
            if (!$stores) fail('Choose the stores this area manager looks after');
            foreach ($stores as $sid) active_store($sid);
        }
        if (row('SELECT id FROM users WHERE email = ? AND id <> ?', [$f['email'], $id])) fail('Another login already uses that email');
        $pass = (string)($b['password'] ?? '');
        if ($pass !== '' && strlen($pass) < 10) fail('Password must be at least 10 characters');
        confirm_password($user);
        if ($old) {
            if ($old['role'] === 'owner' && $role !== 'owner' && owner_count() <= 1) fail('There must always be at least one owner');
            if ($old['role'] === 'admin' && $role !== 'admin' && admin_count() <= 1) fail('There must always be at least one admin (IT support)');
            q('UPDATE users SET name = ?, email = ?, role = ?, store_id = ? WHERE id = ?', [...array_values($f), $id]);
            if ($pass !== '') q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $id]);
            audit(null, 'user', "Updated login: {$f['email']} ({$f['role']})" . ($pass !== '' ? ', password reset' : ''));
        } else {
            if ($pass === '') fail('Set a starting password (10+ characters)');
            q('INSERT INTO users (name, email, password_hash, role, store_id, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
                [$f['name'], $f['email'], password_hash($pass, PASSWORD_DEFAULT), $f['role'], $f['store_id'], now()]);
            $id = (int)db()->lastInsertId();
            audit(null, 'user', "Added login: {$f['email']} ({$f['role']})");
        }
        q('DELETE FROM user_stores WHERE user_id = ?', [$id]);
        foreach ($stores as $sid) q('INSERT INTO user_stores (user_id, store_id) VALUES (?, ?)', [$id, $sid]);
        json(['ok' => true, 'users' => users_list()]);

    case 'user_active':
        $b = body();
        $id = (int)($b['id'] ?? 0);
        $u = row('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) fail('User not found', 404);
        $active = !empty($b['active']) ? 1 : 0;
        // The owner may switch an admin login off (e.g. if IT support changes), but only an admin can switch one back on.
        if ($u['role'] === 'admin' && $active && $user['role'] !== 'admin') fail('Only IT support (an admin) can switch an admin login back on', 403);
        if (!$active && $id === $user['id']) fail('You cannot disable your own login');
        if (!$active && $u['role'] === 'owner' && owner_count() <= 1) fail('There must always be at least one active owner');
        if (!$active && $u['role'] === 'admin' && $user['role'] === 'admin' && admin_count() <= 1) fail('There must always be at least one active admin');
        q('UPDATE users SET active = ? WHERE id = ?', [$active, $id]);
        if (!$active) {
            q('DELETE FROM user_devices WHERE user_id = ?', [$id]);
            q('DELETE FROM push_subs WHERE user_id = ?', [$id]);
        }
        audit(null, 'user', ($active ? 'Enabled' : 'Disabled') . " login: {$u['email']}");
        json(['ok' => true]);

    case 'user_delete':
        confirm_password($user);
        $id = (int)(body()['id'] ?? 0);
        $u = row('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) fail('User not found', 404);
        if ($id === $user['id']) fail('You cannot delete your own login');
        if ($u['role'] === 'admin' && $user['role'] !== 'admin') fail('Only IT support (an admin) can delete an admin login', 403);
        if ($u['role'] === 'owner' && owner_count() <= 1) fail('There must always be at least one owner');
        if ($u['role'] === 'admin' && admin_count() <= 1) fail('There must always be at least one admin (IT support)');
        // Audit rows keep their user_id; the name shows as blank afterwards, the detail text stays.
        q('UPDATE checks SET checked_by = NULL WHERE checked_by = ?', [$id]);
        q('UPDATE documents SET uploaded_by = NULL WHERE uploaded_by = ?', [$id]);
        foreach (['user_stores', 'user_devices', 'push_subs', 'user_prefs', 'notebook', 'password_resets'] as $t) q("DELETE FROM $t WHERE user_id = ?", [$id]);
        q('DELETE FROM users WHERE id = ?', [$id]);
        audit(null, 'user_delete', "Deleted login: {$u['email']}");
        json(['ok' => true]);

    // ------------------------------------------------------------- exports
    case 'log_export':
        // Reports are built in the browser from data this user can already see; this records that a file left the system.
        $b = body();
        $what = str($b['what'] ?? '', 80);
        $personal = !empty($b['personal']);
        if ($personal) need($user, ['candidates.export', 'pay.manage']);
        audit(null, 'export', "Exported $what (" . ($personal ? 'WITH personal information' : 'anonymised') . ', ' . (int)($b['rows'] ?? 0) . ' rows)');
        json(['ok' => true]);

    // ------------------------------------------------------- CV inbox (email)
    case 'inbox_status':
        json([
            'settings' => inbox_public_settings(),
            'items' => array_map(fn($r) => ints($r, ['id', 'candidate_id']), rows(
                "SELECT id, from_email, subject, received_at, candidate_id, status, mail_state, error, created_at FROM inbox_items
                 WHERE status <> 'not_cv' ORDER BY id DESC LIMIT 40"
            )),
            'sodium' => function_exists('sodium_crypto_secretbox'),
        ]);

    case 'inbox_settings_save':
        confirm_password($user);
        $b = body();
        $map = [
            'inbox_enabled' => !empty($b['inbox_enabled']) ? '1' : '0',
            'inbox_host' => str($b['inbox_host'] ?? 'imap.gmail.com', 120),
            'inbox_port' => (string)max(1, min(65535, (int)($b['inbox_port'] ?? 993))),
            'inbox_secure' => ($b['inbox_secure'] ?? 'ssl') === 'none' ? 'none' : 'ssl',
            'inbox_user' => strtolower(str($b['inbox_user'] ?? '', 190)),
            'inbox_folder' => str($b['inbox_folder'] ?? 'INBOX', 120) ?: 'INBOX',
            'inbox_match' => ($b['inbox_match'] ?? '') === 'all' ? 'all' : 'keywords',
            'inbox_after' => one_of($b['inbox_after'] ?? 'bin', ['bin', 'label', 'keep']) ?: 'bin',
            'inbox_label' => str($b['inbox_label'] ?? 'Recruitment Desk CVs', 80) ?: 'Recruitment Desk CVs',
            'inbox_store' => (string)(int)($b['inbox_store'] ?? 0),
            'inbox_days' => (string)max(1, min(365, (int)($b['inbox_days'] ?? 30))),
            'inbox_ack' => !empty($b['inbox_ack']) ? '1' : '0',
            'smtp_host' => str($b['smtp_host'] ?? 'smtp.gmail.com', 120),
            'smtp_port' => (string)max(1, min(65535, (int)($b['smtp_port'] ?? 465))),
        ];
        if ($map['inbox_host'] === '' || !preg_match('/^[a-z0-9.-]+$/i', $map['inbox_host'])) fail('Mail server name looks wrong');
        if ($map['inbox_user'] !== '' && !filter_var($map['inbox_user'], FILTER_VALIDATE_EMAIL)) fail('Mailbox email looks wrong');
        foreach ($map as $k => $v) set_setting($k, $v);
        $pass = preg_replace('/\s+/', '', (string)($b['inbox_pass'] ?? '')); // Gmail shows app passwords in groups of four
        if ($pass !== '') set_setting('inbox_pass', encrypt_secret($pass));
        if (!empty($b['clear_password'])) set_setting('inbox_pass', '');
        audit(null, 'inbox', 'Mailbox settings updated' . ($pass !== '' ? ' (new app password saved)' : ''));
        json(['settings' => inbox_public_settings()]);

    case 'inbox_test':
        try {
            $imap = inbox_connect(inbox_settings());
            $folders = array_column($imap->listFolders(), 'name');
            $out = ['ok' => true, 'folders' => $folders, 'gmail' => $imap->has('X-GM-EXT-1'), 'trash' => $imap->specialFolder('\\Trash')];
            $imap->logout();
            json($out);
        } catch (ImapError $e) {
            json(['ok' => false, 'error' => $e->getMessage()]);
        }

    case 'inbox_run':
        json(['result' => inbox_run()]);

    case 'not_a_cv':
        $id = (int)(body()['id'] ?? 0);
        $c = candidate_for($user, $id);
        if ($c['origin'] !== 'email') fail('This candidate was not imported from email');
        $item = row('SELECT * FROM inbox_items WHERE candidate_id = ?', [$id]);
        $msg = 'No email record found.';
        if ($item) {
            try { $msg = inbox_return_email($item); } catch (ImapError $e) { $msg = 'Could not move the email back: ' . $e->getMessage(); }
            q("UPDATE inbox_items SET status = 'not_cv', candidate_id = NULL, from_email = '', subject = '', mail_state = 'inbox' WHERE id = ?", [$item['id']]);
        }
        delete_candidate_completely($id);
        audit(null, 'not_cv', 'Imported email #' . ($item['id'] ?? '?') . " marked as not a CV and removed. $msg");
        json(['ok' => true, 'message' => $msg]);

    case 'rereview':
        $id = (int)(body()['id'] ?? 0);
        $c = candidate_for($user, $id);
        $d = row("SELECT * FROM documents WHERE candidate_id = ? AND kind = 'cv' AND archived_at IS NULL ORDER BY id DESC LIMIT 1", [$id]);
        if (!$d) fail('Upload a CV first (document type: CV)');
        $content = (string)@file_get_contents(storage_dir() . '/' . $d['stored_name']);
        $text = cv_text($content, $d['mime'], $d['original_name']);
        $vac = $c['vacancy_id'] ? row('SELECT * FROM vacancies WHERE id = ?', [$c['vacancy_id']]) : null;
        $review = cv_review($text, cv_extract($text, ''), $vac);
        q('UPDATE candidates SET auto_review = ? WHERE id = ?', [json_encode($review), $id]);
        audit($id, 'review', 'Automatic review re-run: ' . ($review['score'] === null ? 'CV unreadable' : "{$review['score']}/100"));
        json(['review' => $review]);

    // -------------------------------------------------------------- employees
    case 'employee':
        $e = employee_for($user, (int)($_GET['id'] ?? 0));
        json([
            'employee' => employee_out($e, $user),
            'reviews' => array_map(
                fn($r) => ['scores' => json_decode((string)$r['scores'], true) ?: []] + ints($r, ['id', 'employee_id', 'reviewer_id']),
                can($user, 'reviews.view') ? rows('SELECT * FROM reviews WHERE employee_id = ? ORDER BY review_date DESC, id DESC', [$e['id']]) : []
            ),
        ]);

    case 'employee_save':
        $b = body();
        $f = employee_fields($b);
        require_store($user, $f['store_id']);
        active_store($f['store_id']);
        if (!empty($b['id'])) {
            $old = employee_for($user, (int)$b['id']);
            $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
            q("UPDATE employees SET $sets, updated_at = ? WHERE id = ?", [...array_values($f), now(), $old['id']]);
            $id = (int)$old['id'];
            audit(null, 'employee', "Updated employee #$id ({$f['first_name']} {$f['last_name']})");
        } else {
            $f += ['source' => 'manual', 'created_at' => now(), 'updated_at' => now()];
            q('INSERT INTO employees (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
            $id = (int)db()->lastInsertId();
            audit(null, 'employee', "Added employee #$id ({$f['first_name']} {$f['last_name']})");
        }
        json(['employee' => employee_out(employee_for($user, $id), $user)]);

    case 'employee_delete':
        confirm_password($user);
        $e = employee_for($user, (int)(body()['id'] ?? 0));
        q('DELETE FROM reviews WHERE employee_id = ?', [$e['id']]);
        q('DELETE FROM employees WHERE id = ?', [$e['id']]);
        audit(null, 'employee_delete', "Deleted employee #{$e['id']} and their reviews");
        json(['ok' => true]);

    case 'review_save':
        $b = body();
        $e = employee_for($user, (int)($b['employee_id'] ?? 0));
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['review_date'] ?? '')) ? $b['review_date'] : date('Y-m-d');
        $scores = [];
        foreach (REVIEW_CRITERIA as $k) {
            $v = (int)($b['scores'][$k] ?? 0);
            if ($v >= 1 && $v <= 5) $scores[$k] = $v;
        }
        if (!$scores) fail('Score at least one area from 1 to 5');
        $overall = round(array_sum($scores) / count($scores), 1);
        $next = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['next_review'] ?? '')) ? $b['next_review'] : null;
        $vals = [
            $date, one_of($b['review_type'] ?? 'regular', ['probation', 'regular', 'annual', 'ad_hoc']) ?: 'regular', json_encode($scores), $overall,
            str($b['strengths'] ?? '', 3000), str($b['improve'] ?? '', 3000), str($b['goals'] ?? '', 3000), $next,
        ];
        if (!empty($b['id'])) {
            $r = row('SELECT * FROM reviews WHERE id = ? AND employee_id = ?', [(int)$b['id'], $e['id']]);
            if (!$r) fail('Review not found', 404);
            q('UPDATE reviews SET review_date = ?, review_type = ?, scores = ?, overall = ?, strengths = ?, improve = ?, goals = ?, next_review = ? WHERE id = ?', [...$vals, $r['id']]);
        } else {
            q('INSERT INTO reviews (review_date, review_type, scores, overall, strengths, improve, goals, next_review, employee_id, reviewer_id, reviewer_name, source, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...$vals, $e['id'], $user['id'], $user['name'], 'app', now()]);
        }
        if ($e['status'] === 'probation' && ($b['end_probation'] ?? false)) q("UPDATE employees SET status = 'active' WHERE id = ?", [$e['id']]);
        q('UPDATE employees SET updated_at = ? WHERE id = ?', [now(), $e['id']]);
        audit(null, 'review', "Review saved for employee #{$e['id']}: overall $overall/5");
        json(['ok' => true]);

    case 'review_delete':
        confirm_password($user);
        $r = row('SELECT * FROM reviews WHERE id = ?', [(int)(body()['id'] ?? 0)]);
        if (!$r) fail('Review not found', 404);
        employee_for($user, (int)$r['employee_id']);
        q('DELETE FROM reviews WHERE id = ?', [$r['id']]);
        audit(null, 'review_delete', "Deleted a review for employee #{$r['employee_id']}");
        json(['ok' => true]);

    case 'employees_import':
        // Rows come from an Excel/CSV file read in the browser; every value is validated again here.
        $b = body();
        $rowsIn = array_slice((array)($b['rows'] ?? []), 0, 3000);
        $defaultStore = (int)($b['store_id'] ?? 0);
        $update = !empty($b['update_existing']);
        $stores = rows('SELECT id, name FROM stores');
        $res = ['created' => 0, 'updated' => 0, 'skipped' => 0, 'reviews' => 0, 'errors' => []];
        $pdo = db();
        $pdo->beginTransaction();
        foreach ($rowsIn as $i => $in) {
            if (!is_array($in)) continue;
            $line = (int)($in['_row'] ?? $i + 2);
            $sid = $defaultStore;
            if (!empty($in['store'])) {
                foreach ($stores as $st) {
                    $short = trim(str_ireplace('cash converters', '', $st['name']));
                    if ($short !== '' && stripos((string)$in['store'], $short) !== false) { $sid = (int)$st['id']; break; }
                }
            }
            $in['store_id'] = $sid;
            $f = employee_fields($in, false);
            if ($f === null) { $res['skipped']++; $res['errors'][] = "Row $line: first and last name are required"; continue; }
            if (!row('SELECT id FROM stores WHERE id = ?', [$f['store_id']])) { $res['skipped']++; $res['errors'][] = "Row $line: unknown store"; continue; }
            $match = null;
            if ($f['id_number'] !== '') $match = row('SELECT * FROM employees WHERE id_number = ?', [$f['id_number']]);
            if (!$match && $f['employee_no'] !== '') $match = row('SELECT * FROM employees WHERE employee_no = ?', [$f['employee_no']]);
            if (!$match) $match = row('SELECT * FROM employees WHERE LOWER(first_name) = LOWER(?) AND LOWER(last_name) = LOWER(?) AND store_id = ?', [$f['first_name'], $f['last_name'], $f['store_id']]);
            if ($match && !$update) { $eid = (int)$match['id']; $res['skipped']++; }
            elseif ($match) {
                $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
                q("UPDATE employees SET $sets, updated_at = ? WHERE id = ?", [...array_values($f), now(), $match['id']]);
                $eid = (int)$match['id']; $res['updated']++;
            } else {
                $f += ['source' => 'excel', 'created_at' => now(), 'updated_at' => now()];
                q('INSERT INTO employees (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
                $eid = (int)$pdo->lastInsertId(); $res['created']++;
            }
            // Optional past review on the same row (e.g. "Last review date", "Rating", "Comments").
            $rd = (string)($in['review_date'] ?? '');
            $ro = isset($in['review_overall']) && $in['review_overall'] !== '' ? (float)$in['review_overall'] : null;
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $rd) && ($ro !== null || !empty($in['review_comments']))) {
                if ($ro !== null && $ro > 10) $ro = round($ro / 20, 1);      // percentage → 1-5
                elseif ($ro !== null && $ro > 5) $ro = round($ro / 2, 1);    // out of 10 → 1-5
                if (!row('SELECT id FROM reviews WHERE employee_id = ? AND review_date = ?', [$eid, $rd])) {
                    q("INSERT INTO reviews (employee_id, review_date, review_type, scores, overall, strengths, improve, goals, next_review, reviewer_id, reviewer_name, source, created_at)
                       VALUES (?, ?, 'regular', '{}', ?, ?, '', '', NULL, NULL, ?, 'excel', ?)",
                        [$eid, $rd, $ro !== null ? max(1, min(5, $ro)) : null, str($in['review_comments'] ?? '', 3000), str($in['reviewer'] ?? 'Imported from Excel', 120), now()]);
                    $res['reviews']++;
                }
            }
        }
        $pdo->commit();
        audit(null, 'employees_import', "Excel import: {$res['created']} added, {$res['updated']} updated, {$res['skipped']} skipped, {$res['reviews']} past reviews");
        json($res);

    // ------------------------------------------------------ storage & archive
    case 'storage_stats':
        $live = row('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM documents WHERE archived_at IS NULL');
        $arch = row('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM documents WHERE archived_at IS NOT NULL');
        if (config()['db_driver'] === 'sqlite') $dbBytes = (int)@filesize(config()['sqlite_path']);
        else $dbBytes = (int)(row('SELECT COALESCE(SUM(data_length + index_length), 0) AS b FROM information_schema.tables WHERE table_schema = DATABASE()')['b'] ?? 0);
        $allow = (float)setting('storage_allowance_gb', 10);
        $used = (int)$live['bytes'] + $dbBytes;
        json([
            'files' => (int)$live['n'], 'file_bytes' => (int)$live['bytes'], 'db_bytes' => $dbBytes, 'used_bytes' => $used,
            'archived_files' => (int)$arch['n'], 'archived_bytes' => (int)$arch['bytes'],
            'allowance_gb' => $allow, 'percent' => $allow > 0 ? round($used / ($allow * 1073741824) * 100, 1) : 0,
            'threshold' => (int)setting('storage_threshold', 50),
        ]);

    case 'archive_list':
        $days = max(0, (int)($_GET['older_than_days'] ?? 30));
        $cut = date('Y-m-d H:i:s', time() - $days * 86400);
        json(['files' => array_map(fn($r) => ints($r, ['id', 'candidate_id', 'size', 'store_id']), rows(
            "SELECT d.id, d.candidate_id, d.kind, d.original_name, d.size, d.sha256, d.uploaded_at,
                    c.first_name, c.last_name, c.stage, c.store_id
             FROM documents d JOIN candidates c ON c.id = d.candidate_id
             WHERE d.archived_at IS NULL AND d.uploaded_at <= ? ORDER BY d.uploaded_at LIMIT 500", [$cut]
        ))]);

    case 'archive_confirm':
        // Called only after the laptop app has written each file and re-checked its SHA-256 fingerprint.
        $done = 0; $bytes = 0;
        foreach (array_slice((array)(body()['items'] ?? []), 0, 500) as $it) {
            $d = row('SELECT * FROM documents WHERE id = ? AND archived_at IS NULL', [(int)($it['id'] ?? 0)]);
            if (!$d || !hash_equals($d['sha256'], (string)($it['sha256'] ?? ''))) continue;
            @unlink(storage_dir() . '/' . $d['stored_name']);
            q('UPDATE documents SET archived_at = ? WHERE id = ?', [now(), $d['id']]);
            $done++; $bytes += (int)$d['size'];
        }
        audit(null, 'archive', "Archived $done file(s) (" . round($bytes / 1048576, 1) . ' MB) to the owner laptop and removed them from the server');
        json(['archived' => $done, 'bytes' => $bytes]);

    // ------------------------------------------------- desk: prefs, calendar, notebook
    case 'prefs_save':
        $raw = json_encode(body()['prefs'] ?? new stdClass());
        if (strlen($raw) > 20000) fail('Layout is too large');
        if (row('SELECT user_id FROM user_prefs WHERE user_id = ?', [$user['id']])) q('UPDATE user_prefs SET prefs = ?, updated_at = ? WHERE user_id = ?', [$raw, now(), $user['id']]);
        else q('INSERT INTO user_prefs (user_id, prefs, updated_at) VALUES (?, ?, ?)', [$user['id'], $raw, now()]);
        json(['ok' => true]);

    case 'event_save':
        $b = body();
        $title = str($b['title'] ?? '', 160);
        if ($title === '') fail('Give the event a title');
        $dt = fn($v) => preg_match('/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/', (string)$v) ? (strlen((string)$v) === 10 ? "$v 00:00:00" : substr("$v:00", 0, 19)) : null;
        $start = $dt(str_replace('T', ' ', (string)($b['starts_at'] ?? '')));
        if (!$start) fail('Choose a date');
        $endAt = $dt(str_replace('T', ' ', (string)($b['ends_at'] ?? '')));
        if ($endAt && $endAt < $start) fail('The end is before the start');
        $sid = !empty($b['store_id']) ? (int)$b['store_id'] : null;
        if ($sid) require_store($user, $sid);
        $f = [
            'title' => $title, 'starts_at' => $start, 'ends_at' => $endAt, 'all_day' => !empty($b['all_day']) ? 1 : 0,
            'location' => str($b['location'] ?? '', 160), 'notes' => str($b['notes'] ?? '', 3000),
            'kind' => one_of($b['kind'] ?? 'meeting', ['meeting', 'interview', 'review', 'personal', 'other']) ?: 'meeting',
            'store_id' => $sid, 'candidate_id' => !empty($b['candidate_id']) ? (int)$b['candidate_id'] : null, 'employee_id' => !empty($b['employee_id']) ? (int)$b['employee_id'] : null,
        ];
        if ($f['candidate_id']) candidate_for($user, $f['candidate_id']);
        if ($f['employee_id']) employee_for($user, $f['employee_id']);
        if (!empty($b['id'])) {
            $ev = row('SELECT * FROM events WHERE id = ?', [(int)$b['id']]);
            if (!$ev || ((int)$ev['user_id'] !== $user['id'] && !is_owner($user))) fail('Event not found', 404);
            $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
            q("UPDATE events SET $sets, updated_at = ? WHERE id = ?", [...array_values($f), now(), $ev['id']]);
        } else {
            $f += ['user_id' => $user['id'], 'created_at' => now(), 'updated_at' => now()];
            q('INSERT INTO events (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
        }
        if ($f['candidate_id']) audit($f['candidate_id'], 'event', "Scheduled: $title on " . substr($start, 0, 16));
        json(['ok' => true]);

    case 'event_delete':
        $ev = row('SELECT * FROM events WHERE id = ?', [(int)(body()['id'] ?? 0)]);
        if (!$ev || ((int)$ev['user_id'] !== $user['id'] && !is_owner($user))) fail('Event not found', 404);
        q('DELETE FROM events WHERE id = ?', [$ev['id']]);
        json(['ok' => true]);

    case 'notebook_save':
        $b = body();
        $f = ['title' => str($b['title'] ?? '', 160), 'body' => str($b['body'] ?? '', 20000), 'pinned' => !empty($b['pinned']) ? 1 : 0, 'color' => one_of($b['color'] ?? '', ['', 'yellow', 'pink', 'blue', 'green'])];
        if (!empty($b['id'])) {
            $n = row('SELECT * FROM notebook WHERE id = ? AND user_id = ?', [(int)$b['id'], $user['id']]);
            if (!$n) fail('Note not found', 404);
            q('UPDATE notebook SET title = ?, body = ?, pinned = ?, color = ?, updated_at = ? WHERE id = ?', [...array_values($f), now(), $n['id']]);
            $id = (int)$n['id'];
        } else {
            q('INSERT INTO notebook (user_id, title, body, pinned, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [$user['id'], ...array_values($f), now(), now()]);
            $id = (int)db()->lastInsertId();
        }
        json(['note' => ints(row('SELECT * FROM notebook WHERE id = ?', [$id]), ['id', 'user_id', 'pinned'])]);

    case 'notebook_delete':
        q('DELETE FROM notebook WHERE id = ? AND user_id = ?', [(int)(body()['id'] ?? 0), $user['id']]);
        json(['ok' => true]);

    case 'ics_link':
        $token = bin2hex(random_bytes(24));
        q('UPDATE users SET ics_token = ? WHERE id = ?', [$token, $user['id']]);
        audit(null, 'calendar', 'Phone calendar link created (old link stops working)');
        json(['token' => $token]);

    case 'notifications_read':
        $b = body();
        if (!empty($b['all'])) q('UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND (user_id IS NULL OR user_id = ?)', [now(), $user['id']]);
        else q('UPDATE notifications SET read_at = ? WHERE id = ? AND (user_id IS NULL OR user_id = ?)', [now(), (int)($b['id'] ?? 0), $user['id']]);
        json(['ok' => true]);

    // ------------------------------------------------------------ pay day
    case 'employee_pay_save':
        confirm_password($user);
        $b = body();
        $e = employee_for($user, (int)($b['id'] ?? 0));
        $acc = preg_replace('/\D/', '', (string)($b['account_no'] ?? ''));
        if ($acc !== '' && (strlen($acc) < 6 || strlen($acc) > 16)) fail('Account number should be 6 to 16 digits');
        $branch = preg_replace('/\D/', '', (string)($b['branch_code'] ?? ''));
        if ($branch !== '' && strlen($branch) !== 6) fail('Branch code should be 6 digits (universal branch codes are fine)');
        $f = [
            'pay_type' => one_of($b['pay_type'] ?? 'monthly', ['monthly', 'weekly', 'hourly']) ?: 'monthly',
            'pay_rate' => isset($b['pay_rate']) && $b['pay_rate'] !== '' ? max(0, min(10000000, (int)$b['pay_rate'])) : null,
            'bank_name' => str($b['bank_name'] ?? '', 60), 'account_holder' => str($b['account_holder'] ?? '', 120),
            'branch_code' => $branch, 'account_type' => one_of($b['account_type'] ?? '', ['', 'cheque', 'savings', 'transmission']),
        ];
        $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
        q("UPDATE employees SET $sets, updated_at = ? WHERE id = ?", [...array_values($f), now(), $e['id']]);
        if ($acc !== '') q('UPDATE employees SET account_no_enc = ?, account_last4 = ? WHERE id = ?', [encrypt_secret($acc), substr($acc, -4), $e['id']]);
        if (!empty($b['clear_account'])) q("UPDATE employees SET account_no_enc = NULL, account_last4 = '' WHERE id = ?", [$e['id']]);
        audit(null, 'pay', "Pay/bank details updated for employee #{$e['id']}" . ($acc !== '' ? ' (new account number)' : ''));
        json(['employee' => employee_out(employee_for($user, (int)$e['id']), $user)]);

    case 'employee_bank_reveal':
        confirm_password($user);
        $e = employee_for($user, (int)(body()['id'] ?? 0));
        audit(null, 'pay', "Viewed full bank account number of employee #{$e['id']}");
        json(['account_no' => $e['account_no_enc'] ? decrypt_secret($e['account_no_enc']) : '']);

    case 'payrun':
        $period = preg_match('/^\d{4}-\d{2}$/', (string)($_GET['period'] ?? '')) ? $_GET['period'] : date('Y-m');
        $people = [];
        $tot = ['base' => 0, 'extras' => 0, 'deductions' => 0, 'total' => 0, 'paid' => 0, 'paid_count' => 0, 'missing' => 0];
        foreach (pay_people($period) as $e) {
            $line = pay_line($e, $period);
            $people[] = employee_out($e, $user) + ['pay' => $line];
            $tot['base'] += $line['base_cents'] ?? 0; $tot['extras'] += $line['extras_cents']; $tot['deductions'] += $line['deductions_cents'];
            $tot['total'] += $line['total_cents'] ?? 0;
            if ($line['paid_at']) { $tot['paid'] += $line['paid_cents'] ?? 0; $tot['paid_count']++; }
            if ($line['total_cents'] === null) $tot['missing']++;
        }
        json([
            'period' => $period, 'label' => period_label($period), 'pay_date' => pay_date($period, task_settings()['pay_day_rule'])->format('Y-m-d'),
            'people' => $people, 'totals' => $tot, 'business_bank' => setting('business_bank', ''),
        ]);

    case 'payrun_base':
        $b = body();
        $period = preg_match('/^\d{4}-\d{2}$/', (string)($b['period'] ?? '')) ? $b['period'] : fail('Bad month');
        $e = employee_for($user, (int)($b['employee_id'] ?? 0));
        $run = ensure_run($period, (int)$e['id']);
        if ($run['paid_at']) fail('Already marked as paid. Undo “paid” first to change it.');
        $base = isset($b['base']) && $b['base'] !== '' && $b['base'] !== null ? (int)round(max(0, (float)$b['base']) * 100) : null;
        $hours = isset($b['hours']) && $b['hours'] !== '' && $b['hours'] !== null ? max(0, min(744, (float)$b['hours'])) : null;
        q('UPDATE pay_runs SET base_cents = ?, hours = ? WHERE id = ?', [$base, $hours, $run['id']]);
        json(['pay' => pay_line($e, $period)]);

    case 'pay_item_save':
        $b = body();
        $period = preg_match('/^\d{4}-\d{2}$/', (string)($b['period'] ?? '')) ? $b['period'] : fail('Bad month');
        $e = employee_for($user, (int)($b['employee_id'] ?? 0));
        $kind = (string)($b['kind'] ?? '');
        if (!isset(PAY_KINDS[$kind])) fail('Choose what kind of amount this is');
        $cents = (int)round((float)($b['amount'] ?? 0) * 100);
        if ($cents <= 0) fail('Enter an amount above R0');
        $consent = str($b['consent_note'] ?? '');
        // BCEA s34: money may only be taken off pay with the employee's written agreement (or by law/court order).
        if (PAY_KINDS[$kind] < 0 && !in_array($kind, ['paye', 'uif'], true) && $consent === '') fail('Note the employee’s written agreement for this deduction (required by the BCEA, section 34)');
        $run = ensure_run($period, (int)$e['id']);
        if ($run['paid_at']) fail('Already marked as paid. Undo “paid” first to change it.');
        q('INSERT INTO pay_items (period, employee_id, kind, label, amount_cents, consent_note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$period, $e['id'], $kind, str($b['label'] ?? '', 120), $cents, $consent, $user['id'], now()]);
        audit(null, 'pay', ucfirst($kind) . " of R" . rands($cents) . " added for employee #{$e['id']} ($period)" . ($b['label'] ?? '' ? ': ' . str($b['label'], 120) : ''));
        json(['pay' => pay_line($e, $period)]);

    case 'pay_item_delete':
        $it = row('SELECT * FROM pay_items WHERE id = ?', [(int)(body()['id'] ?? 0)]);
        if (!$it) fail('Not found', 404);
        $e = employee_for($user, (int)$it['employee_id']);
        $run = row('SELECT * FROM pay_runs WHERE period = ? AND employee_id = ?', [$it['period'], $e['id']]);
        if ($run && $run['paid_at']) fail('Already marked as paid. Undo “paid” first to change it.');
        q('DELETE FROM pay_items WHERE id = ?', [$it['id']]);
        audit(null, 'pay', "Removed {$it['kind']} of R" . rands((int)$it['amount_cents']) . " for employee #{$e['id']} ({$it['period']})");
        json(['pay' => pay_line($e, $it['period'])]);

    case 'payrun_mark':
        $b = body();
        $period = preg_match('/^\d{4}-\d{2}$/', (string)($b['period'] ?? '')) ? $b['period'] : fail('Bad month');
        $ids = isset($b['employee_ids']) ? array_map('intval', (array)$b['employee_ids']) : [(int)($b['employee_id'] ?? 0)];
        $paid = !empty($b['paid']);
        $ref = str($b['reference'] ?? '', 60);
        $done = 0; $sum = 0;
        foreach (array_slice($ids, 0, 500) as $eid) {
            $e = employee_for($user, $eid);
            $line = pay_line($e, $period);
            $run = ensure_run($period, $eid);
            if ($paid) {
                if ($run['paid_at'] || $line['total_cents'] === null) continue;
                q('UPDATE pay_runs SET paid_at = ?, paid_cents = ?, paid_by = ?, reference = ? WHERE id = ?', [now(), $line['total_cents'], $user['id'], $ref, $run['id']]);
                $sum += $line['total_cents'];
            } else {
                q("UPDATE pay_runs SET paid_at = NULL, paid_cents = NULL, reference = '' WHERE id = ?", [$run['id']]);
            }
            $done++;
        }
        audit(null, 'pay', ($paid ? "Marked $done employee(s) paid for $period, R" . rands($sum) : "Undid paid for $done employee(s), $period") . ($ref !== '' ? " — ref $ref" : ''));
        json(['done' => $done, 'paid_cents' => $sum]);

    case 'payrun_bank':
        // Full account numbers for the pay screen, only after the password, only for this month's people.
        confirm_password($user);
        $period = preg_match('/^\d{4}-\d{2}$/', (string)(body()['period'] ?? '')) ? body()['period'] : fail('Bad month');
        $out = [];
        foreach (pay_people($period) as $e) if ($e['account_no_enc']) $out[(int)$e['id']] = decrypt_secret($e['account_no_enc']);
        audit(null, 'pay', 'Opened bank account numbers for paying ' . period_label($period) . ' (' . count($out) . ' people)');
        json(['accounts' => $out]);

    case 'payrun_export':
        confirm_password($user);
        $b = body();
        $period = preg_match('/^\d{4}-\d{2}$/', (string)($b['period'] ?? '')) ? $b['period'] : fail('Bad month');
        $unpaidOnly = !empty($b['unpaid_only']);
        $stores = array_column(rows('SELECT id, name FROM stores'), 'name', 'id');
        $ref = 'Salary ' . (new DateTimeImmutable("$period-01"))->format('M Y');
        $out = "\xEF\xBB\xBF\"Beneficiary name\",\"Bank\",\"Branch code\",\"Account number\",\"Account type\",\"Amount\",\"Their reference\",\"Employee no\",\"Store\",\"Base\",\"Extras\",\"Deductions\"\r\n";
        $n = 0;
        foreach (pay_people($period) as $e) {
            $line = pay_line($e, $period);
            if ($line['total_cents'] === null || ($unpaidOnly && $line['paid_at'])) continue;
            $cells = [$e['account_holder'] ?: "{$e['first_name']} {$e['last_name']}", $e['bank_name'], $e['branch_code'], $e['account_no_enc'] ? decrypt_secret($e['account_no_enc']) : '',
                $e['account_type'], rands($line['total_cents']), $ref, $e['employee_no'], $stores[$e['store_id']] ?? '', rands($line['base_cents']), rands($line['extras_cents']), rands($line['deductions_cents'])];
            $out .= implode(',', array_map(fn($c) => '"' . str_replace('"', '""', (string)$c) . '"', $cells)) . "\r\n";
            $n++;
        }
        audit(null, 'export', "Pay run $period bank file downloaded WITH account numbers ($n people)");
        json(['csv' => $out, 'filename' => "pay-run-$period.csv"]);

    // ----------------------------------------------- monthly reports & schedule
    case 'monthly_reports':
        json(['reports' => array_map(fn($r) => ['period' => $r['period'], 'created_at' => $r['created_at'], 'created_by' => $r['created_by']],
            rows('SELECT period, created_at, created_by FROM monthly_reports ORDER BY period DESC'))]);

    case 'monthly_report':
        $r = row('SELECT * FROM monthly_reports WHERE period = ?', [(string)($_GET['period'] ?? '')]);
        if (!$r) fail('Report not found', 404);
        json(['report' => json_decode($r['data'], true), 'csv' => report_csv(json_decode($r['data'], true))]);

    case 'monthly_report_generate':
        $p = (string)(body()['period'] ?? date('Y-m'));
        if (!preg_match('/^\d{4}-\d{2}$/', $p)) fail('Bad month');
        $data = build_monthly_report($p);
        if (row('SELECT id FROM monthly_reports WHERE period = ?', [$p])) q("UPDATE monthly_reports SET data = ?, created_by = 'user', created_at = ? WHERE period = ?", [json_encode($data), now(), $p]);
        else q("INSERT INTO monthly_reports (period, data, created_by, created_at) VALUES (?, ?, 'user', ?)", [$p, json_encode($data), now()]);
        audit(null, 'monthly_report', 'Monthly report (re)built by hand for ' . period_label($p));
        json(['report' => $data]);

    case 'schedule_save':
        $b = body();
        $rule = (string)($b['pay_day_rule'] ?? 'day:25');
        if (!preg_match('/^(day:([1-9]|[12]\d|3[01])|last)$/', $rule)) fail('Choose a pay day');
        set_setting('pay_day_rule', $rule);
        set_setting('pay_reminder_days', (string)max(1, min(14, (int)($b['pay_reminder_days'] ?? 3))));
        set_setting('report_notice_days', (string)max(1, min(14, (int)($b['report_notice_days'] ?? 3))));
        set_setting('notify_email', !empty($b['notify_email']) ? '1' : '0');
        if (isset($b['business_bank'])) set_setting('business_bank', str($b['business_bank'], 40));
        audit(null, 'settings', "Pay day set to $rule; reminders updated");
        json(['schedule' => task_settings()]);

    case 'apply_settings_save':
        $b = body();
        if (isset($b['apply_enabled'])) set_setting('apply_enabled', !empty($b['apply_enabled']) ? '1' : '0');
        if (isset($b['inbox_jobboards'])) set_setting('inbox_jobboards', !empty($b['inbox_jobboards']) ? '1' : '0');
        audit(null, 'settings', 'Online applications / job-board settings changed');
        json(['apply_enabled' => setting('apply_enabled', '1'), 'inbox_jobboards' => setting('inbox_jobboards', '1')]);

    case 'tasks_run':
        json(['done' => daily_tasks()]);

    // ------------------------------------------------ Excel / Google Sheets link
    case 'link_fetch':
        json(fetch_shared_sheet((string)(body()['url'] ?? '')));

    // ------------------------------------------------------- push notifications
    case 'push_key':
        require_once __DIR__ . '/lib/push.php';
        json(['key' => b64u(vapid()['public'])]);

    case 'push_subscribe':
        require_once __DIR__ . '/lib/push.php';
        $b = body();
        $endpoint = (string)($b['endpoint'] ?? '');
        $host = strtolower((string)parse_url($endpoint, PHP_URL_HOST));
        // Only real browser push services (Apple, Google, Mozilla, Microsoft) — never an arbitrary address.
        if (!str_starts_with($endpoint, 'https://') || !preg_match('/(^|\.)(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/', $host)) {
            fail('This browser’s notification service is not supported');
        }
        $p256 = (string)($b['keys']['p256dh'] ?? ''); $auth = (string)($b['keys']['auth'] ?? '');
        if (strlen(b64u_dec($p256)) !== 65 || strlen(b64u_dec($auth)) !== 16) fail('Bad subscription');
        $hash = hash('sha256', $endpoint);
        q('DELETE FROM push_subs WHERE endpoint_hash = ?', [$hash]);
        q('INSERT INTO push_subs (user_id, endpoint, endpoint_hash, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$user['id'], $endpoint, $hash, $p256, $auth, str($b['label'] ?? 'Phone', 120), now()]);
        audit(null, 'push', 'Notifications switched on for ' . str($b['label'] ?? 'a device', 120));
        json(['ok' => true]);

    case 'push_unsubscribe':
        q('DELETE FROM push_subs WHERE endpoint_hash = ? AND user_id = ?', [hash('sha256', (string)(body()['endpoint'] ?? '')), $user['id']]);
        json(['ok' => true]);

    case 'push_devices':
        json(['devices' => array_map(fn($r) => ints($r, ['id']), rows('SELECT id, label, created_at, last_ok FROM push_subs WHERE user_id = ? ORDER BY id DESC', [$user['id']]))]);

    case 'push_test':
        require_once __DIR__ . '/lib/push.php';
        json(['sent' => push_notify('Recruitment Desk', 'Notifications are working on this device ✓', '#/overview', $user['id'])]);

    // ------------------------------------------------------- PIN devices
    case 'pin_setup':
        confirm_password($user);
        $b = body();
        $pin = (string)($b['pin'] ?? '');
        if (!preg_match('/^\d{4}$/', $pin)) fail('The PIN must be 4 digits');
        if (in_array($pin, ['0000', '1111', '1234', '4321', '2222', '9999', '1212', '0123'], true)) fail('That PIN is too easy to guess. Choose another.');
        $token = bin2hex(random_bytes(32));
        q('INSERT INTO user_devices (user_id, token_hash, label, pin_hash, created_at) VALUES (?, ?, ?, ?, ?)',
            [$user['id'], hash('sha256', $token), str($b['label'] ?? 'Phone', 120), password_hash($pin, PASSWORD_DEFAULT), now()]);
        audit(null, 'pin', 'PIN unlock set up on ' . str($b['label'] ?? 'a device', 120));
        json(['token' => $token]);

    case 'pin_devices':
        json(['devices' => array_map(fn($r) => ints($r, ['id']), rows('SELECT id, label, created_at, last_used FROM user_devices WHERE user_id = ? ORDER BY id DESC', [$user['id']]))]);

    case 'pin_remove':
        $b = body();
        if (!empty($b['token'])) q('DELETE FROM user_devices WHERE token_hash = ? AND user_id = ?', [hash('sha256', (string)$b['token']), $user['id']]);
        else q('DELETE FROM user_devices WHERE id = ? AND user_id = ?', [(int)($b['id'] ?? 0), $user['id']]);
        audit(null, 'pin', 'PIN unlock removed from a device');
        json(['ok' => true]);

    // ---------------------------------------------------- owner settings
    case 'audit':
        json(['rows' => array_map(
            fn($r) => ints($r, ['id', 'candidate_id']),
            rows('SELECT a.id, a.candidate_id, a.action, a.detail, a.created_at, u.name AS user_name
                  FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE '
                  . (can($user, 'audit.view') ? '1 = 1' : "a.action IN ('" . implode("', '", SECURITY_ACTIONS) . "')") . ' ORDER BY a.id DESC LIMIT 300')
        )]);

    case 'settings_save':
        $b = body();
        $saved = [];
        if (isset($b['retention_months'])) $saved['retention_months'] = max(1, min(60, (int)$b['retention_months']));
        if (isset($b['review_cycle_months'])) $saved['review_cycle_months'] = max(1, min(24, (int)$b['review_cycle_months']));
        if (isset($b['storage_allowance_gb'])) $saved['storage_allowance_gb'] = max(0.1, min(1000, (float)$b['storage_allowance_gb']));
        if (isset($b['storage_threshold'])) $saved['storage_threshold'] = max(10, min(95, (int)$b['storage_threshold']));
        foreach ($saved as $k => $v) set_setting($k, (string)$v);
        audit(null, 'settings', 'Settings changed: ' . json_encode($saved));
        json(['settings' => $saved]);

    // ------------------------------------------------- IT support (admin only)
    case 'system':
        // Health of the install. Counts and status only: no names, CVs or pay.
        $cfg = config();
        $dir = storage_dir();
        $files = 0; $bytes = 0;
        foreach (glob($dir . '/*.bin') ?: [] as $file) { $files++; $bytes += (int)filesize($file); }
        try {
            $dbBytes = $cfg['db_driver'] === 'sqlite'
                ? (int)@filesize($cfg['sqlite_path'])
                : (int)(row('SELECT SUM(data_length + index_length) AS n FROM information_schema.tables WHERE table_schema = DATABASE()')['n'] ?? 0);
        } catch (Throwable $e) { $dbBytes = 0; }
        $daysAgo = fn(string $t) => $t === '' ? null : (int)floor((time() - strtotime($t)) / 86400);
        $inboxOn = setting('inbox_enabled', '0') === '1';
        $inboxLast = setting('inbox_last_run', '');
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
        $local = in_array($_SERVER['SERVER_NAME'] ?? '', ['localhost', '127.0.0.1'], true);
        $free = @disk_free_space($dir);
        $check = fn(string $label, string $value, string $status, string $fix = '') => compact('label', 'value', 'status', 'fix');
        $checks = [
            $check('PHP version', PHP_VERSION, version_compare(PHP_VERSION, '8.1', '>=') ? 'ok' : 'bad', 'hPanel → Advanced → PHP Configuration → choose PHP 8.2 or newer'),
        ];
        foreach (['pdo' => 'database', 'openssl' => 'push notifications, Gmail', 'sodium' => 'encrypting passwords and bank numbers', 'zip' => 'Word CVs and Excel',
                  'mbstring' => 'text', 'fileinfo' => 'checking uploads'] as $ext => $why) {
            $checks[] = $check("PHP extension: $ext", extension_loaded($ext) ? 'loaded' : 'missing', extension_loaded($ext) ? 'ok' : 'bad', "Switch on \"$ext\" in hPanel → PHP Configuration → PHP Extensions (needed for $why)");
        }
        $checks[] = $check('Secure connection (HTTPS)', $https ? 'on' : ($local ? 'local test' : 'off'), $https || $local ? 'ok' : 'bad', 'hPanel → Security → SSL → install the free SSL and force HTTPS');
        $checks[] = $check('Setup page removed', is_file(__DIR__ . '/install.php') ? 'install.php still on the server' : 'removed', is_file(__DIR__ . '/install.php') ? 'warn' : 'ok', 'Delete api/install.php in hPanel → File Manager');
        $checks[] = $check('File storage writable', is_writable($dir) ? 'yes' : 'no', is_writable($dir) ? 'ok' : 'bad', 'Folder permissions 755 on the storage folder');
        $checks[] = $check('File storage hidden from the web', is_file(__DIR__ . '/storage/.htaccess') ? 'protected' : 'not protected', is_file(__DIR__ . '/storage/.htaccess') ? 'ok' : 'bad', 'Upload storage/.htaccess again from the package');
        $cron = cron_status();
        $checks[] = $check('Reminders cron job', ['active' => 'running, last ' . $cron['last_run'], 'late' => 'late, last ' . $cron['last_run'], 'never' => 'not set up'][$cron['state']],
            $cron['state'] === 'active' ? 'ok' : 'warn', 'See Reminders & cron job below: paste the command into hPanel → Advanced → Cron Jobs');
        $checks[] = $check('Cron script (api/cron.php)', ['ok' => 'present and unchanged', 'changed' => 'changed', 'missing' => 'missing'][$cron['script']],
            $cron['script'] === 'ok' ? 'ok' : 'bad', 'Press the re-check button under Reminders & cron job to restore it');
        if ($inboxOn) $checks[] = $check('Gmail CV inbox', $inboxLast === '' ? 'never checked' : 'last checked ' . $inboxLast, $inboxLast !== '' && $daysAgo($inboxLast) <= 1 ? 'ok' : 'warn', 'Check the cron job; ask the owner to test Gmail in Settings');
        if ($free !== false) $checks[] = $check('Free disk space', round($free / 1073741824, 1) . ' GB', $free > 1073741824 ? 'ok' : 'warn', 'Archive old CVs (owner: Settings → Storage)');
        $mailOk = setting('inbox_user', '') !== '' && setting('inbox_pass', '') !== '';
        $checks[] = $check('Forgot-password emails', $mailOk ? 'can be sent (via ' . setting('inbox_user', '') . ')' : 'Gmail not connected', $mailOk ? 'ok' : 'warn', 'The owner connects Gmail in Settings; reset codes are sent from that mailbox');
        $checks[] = $check('Active admin logins', (string)admin_count(), admin_count() >= 1 ? 'ok' : 'bad');
        $checks[] = $check('Active owner logins', (string)owner_count(), owner_count() >= 1 ? 'ok' : 'warn', 'Add the store owner in Logins');
        $since = date('Y-m-d H:i:s', time() - 7 * 86400);
        json([
            'checks' => $checks,
            'cron' => $cron,
            'reminders' => task_settings(),
            'about' => [
                'php' => PHP_VERSION, 'database' => $cfg['db_driver'], 'database_size' => $dbBytes, 'files' => $files, 'files_size' => $bytes,
                'server_time' => now(), 'timezone' => date_default_timezone_get(),
            ],
            'counts' => [
                'logins' => (int)row('SELECT COUNT(*) AS n FROM users WHERE active = 1')['n'],
                'stores' => (int)row('SELECT COUNT(*) AS n FROM stores WHERE active = 1')['n'],
                'candidates' => (int)row('SELECT COUNT(*) AS n FROM candidates WHERE purged = 0')['n'],
                'employees' => (int)row("SELECT COUNT(*) AS n FROM employees WHERE status <> 'left'")['n'],
                'documents' => (int)row('SELECT COUNT(*) AS n FROM documents WHERE archived_at IS NULL')['n'],
                'phones_with_alerts' => (int)row('SELECT COUNT(*) AS n FROM push_subs')['n'],
                'phones_with_pin' => (int)row('SELECT COUNT(*) AS n FROM user_devices')['n'],
            ],
            'security' => [
                'failed_logins_7d' => (int)row("SELECT COUNT(*) AS n FROM activity WHERE action = 'denied' AND created_at > ?", [$since])['n']
                    + (int)row('SELECT COUNT(*) AS n FROM login_attempts WHERE attempted_at > ?', [$since])['n'],
                'blocked_now' => (int)row('SELECT COUNT(DISTINCT ip) AS n FROM login_attempts WHERE attempted_at > ?', [date('Y-m-d H:i:s', time() - 900)])['n'],
            ],
        ]);

    case 'system_action':
        // Safe maintenance buttons. None of them touch candidate, staff or pay records.
        $do = (string)(body()['action'] ?? '');
        switch ($do) {
            case 'repair':
                foreach (schema(config()['db_driver']) as $sql) db()->exec($sql);
                storage_dir();
                $msg = 'Database tables and storage folder checked. Anything missing was recreated.';
                break;
            case 'cleanup':
                $n = q('DELETE FROM login_attempts WHERE attempted_at < ?', [date('Y-m-d H:i:s', time() - 86400)])->rowCount();
                $n += q('DELETE FROM public_hits WHERE hit_at < ?', [date('Y-m-d H:i:s', time() - 7 * 86400)])->rowCount();
                $n += q('DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?', [date('Y-m-d H:i:s', strtotime('-90 days'))])->rowCount();
                $msg = "Cleaned up $n old log line(s) (sign-in attempts, Apply page counters, read alerts).";
                break;
            case 'unblock':
                $n = q('DELETE FROM login_attempts')->rowCount();
                $msg = $n ? "Cleared $n failed sign-in attempt(s). Anyone who was locked out can try again now." : 'Nobody was locked out.';
                break;
            case 'apply':
            case 'tasks':
                // Apply the reminder settings now: sends anything that is due, exactly as the cron job would.
                $done = daily_tasks();
                $msg = 'Reminders applied' . ($done ? ': ' . implode(', ', (array)$done) : '. Nothing is due right now.');
                break;
            case 'cron_sync':
                // Re-check the cron job: restore the script if needed, then report whether hPanel is running it.
                $did = cron_repair();
                $c = cron_status();
                $msg = ($did === 'ok' ? 'Cron script is present and unchanged. ' : 'Cron script was ' . $did . '. ')
                    . ['active' => "The cron job is running (last run {$c['minutes_ago']} min ago).",
                       'late' => 'The cron job has not run for ' . $c['minutes_ago'] . ' minutes. Check it in hPanel → Advanced → Cron Jobs.',
                       'never' => 'The cron job has never run. Add it in hPanel → Advanced → Cron Jobs with the command shown.'][$c['state']];
                break;
            case 'push_test':
                require_once __DIR__ . '/lib/push.php';
                $sent = push_notify('Recruitment Desk', 'Test alert from IT support', '#/system', $user['id']);
                $msg = $sent ? "Test alert sent to $sent device(s)." : 'No device of yours has alerts switched on (Settings → Phone alerts).';
                break;
            default:
                fail('Unknown action');
        }
        audit(null, 'system', "Maintenance: $do");
        json(['ok' => true, 'message' => $msg]);

    case 'password':
        $b = body();
        $u = row('SELECT password_hash FROM users WHERE id = ?', [$user['id']]);
        if (!password_verify((string)($b['current'] ?? ''), $u['password_hash'])) fail('Current password is wrong');
        $next = (string)($b['next'] ?? '');
        if (strlen($next) < 10) fail('Use at least 10 characters');
        q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($next, PASSWORD_DEFAULT), $user['id']]);
        session_regenerate_id(true);
        audit(null, 'password', 'Password changed');
        json(['ok' => true]);

    default:
        fail('Unknown route', 404);
}

function owner_count(): int
{
    return (int)row("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1")['n'];
}
