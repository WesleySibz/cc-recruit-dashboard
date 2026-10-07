<?php
// Shared bootstrap: config, database, session, JSON helpers, audit log.
declare(strict_types=1);

const STAGES = ['applied', 'screening', 'interview', 'verification', 'offer', 'hired', 'rejected', 'withdrawn'];
const CLOSED_STAGES = ['rejected', 'withdrawn'];
const CHECK_KEYS = ['identity', 'right_to_work', 'qualifications', 'employment', 'references', 'criminal', 'credit'];
const CHECK_STATUSES = ['pending', 'passed', 'failed', 'na'];
const TRANSPORT = ['own_car', 'minibus_taxi', 'bus', 'train', 'lift_club', 'walk', 'bicycle', 'motorbike', 'ehailing', 'company'];
const LICENCES = ['', 'none', 'learner', 'A', 'B', 'EB', 'C1', 'EC'];
const AVAILABILITY = ['', 'full_time', 'part_time', 'weekends', 'flexible'];
const LATE_OK = ['', 'yes', 'needs_transport', 'no'];
const DOC_KINDS = ['cv', 'id', 'qualification', 'reference', 'consent', 'permit', 'other'];
const UPLOAD_TYPES = [
    'pdf'  => ['application/pdf'],
    'doc'  => ['application/msword', 'application/vnd.ms-office', 'application/octet-stream'],
    'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip', 'application/octet-stream'],
    'jpg'  => ['image/jpeg'],
    'jpeg' => ['image/jpeg'],
    'png'  => ['image/png'],
];

function config(): array
{
    static $cfg = null;
    if ($cfg === null) {
        $file = dirname(__DIR__) . '/config.php';
        if (!is_file($file)) {
            fail('Not configured: copy api/config.sample.php to api/config.php', 503);
        }
        $cfg = require $file;
    }
    return $cfg;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = config();
    if ($c['db_driver'] === 'sqlite') {
        $pdo = new PDO('sqlite:' . $c['sqlite_path']);
        $pdo->exec('PRAGMA foreign_keys = ON');
    } else {
        $pdo = new PDO(
            "mysql:host={$c['db_host']};dbname={$c['db_name']};charset=utf8mb4",
            $c['db_user'],
            $c['db_pass']
        );
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
    $pdo->setAttribute(PDO::ATTR_STRINGIFY_FETCHES, false);
    return $pdo;
}

function q(string $sql, array $args = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($args);
    return $st;
}

function row(string $sql, array $args = []): ?array
{
    $r = q($sql, $args)->fetch();
    return $r === false ? null : $r;
}

function rows(string $sql, array $args = []): array
{
    return q($sql, $args)->fetchAll();
}

function now(): string
{
    return date('Y-m-d H:i:s');
}

/** Cast numeric columns so the JSON matches what the front end expects. */
function ints(array $r, array $keys): array
{
    foreach ($keys as $k) {
        if (array_key_exists($k, $r) && $r[$k] !== null) $r[$k] = (int)$r[$k];
    }
    return $r;
}

function json($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(string $message, int $status = 400): void
{
    json(['error' => $message], $status);
}

function body(): array
{
    static $b = null;
    if ($b === null) {
        $raw = file_get_contents('php://input');
        $b = $raw ? (json_decode($raw, true) ?: []) : [];
    }
    return $b;
}

function str($v, int $max = 255): string
{
    return mb_substr(trim((string)($v ?? '')), 0, $max);
}

/** Returns $v if it is one of the allowed values, otherwise '' (never null, never an unexpected value). */
function one_of($v, array $allowed): string
{
    $v = is_string($v) ? $v : '';
    return in_array($v, $allowed, true) ? $v : '';
}

function client_ip(): string
{
    return substr($_SERVER['REMOTE_ADDR'] ?? '', 0, 45);
}

function start_session(): void
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    session_name('ccrecruit');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $https,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
    $ttl = (int)(config()['session_hours'] ?? 8) * 3600;
    if (isset($_SESSION['uid'], $_SESSION['seen']) && time() - $_SESSION['seen'] > $ttl) {
        $_SESSION = [];
        session_destroy();
        session_start();
    }
    if (isset($_SESSION['uid'])) $_SESSION['seen'] = time();
}

// ---- Roles & permissions -------------------------------------------------------------
// One place decides who may do what. The API checks every route against this list
// (index.php → ROUTE_PERMS), and the browser receives the user's permissions to hide
// what they cannot use. Least access: IT support never sees CVs, staff records or pay.
const ROLES = ['admin', 'owner', 'area_manager', 'manager', 'assistant', 'payroll'];
const ROLE_PERMS = [
    // IT support: keeps the system running. Logins, stores, health checks and the security log,
    // but no CVs, staff records, reviews or pay.
    'admin' => ['stores.all', 'stores.manage', 'users.manage', 'audit.system', 'system'],
    // Store owner: everything in the business, every store.
    'owner' => ['stores.all', 'stores.manage', 'users.manage', 'candidates.view', 'candidates.edit', 'candidates.decide', 'candidates.delete',
        'candidates.export', 'vacancies.manage', 'employees.view', 'employees.edit', 'employees.delete', 'employees.import', 'reviews.view',
        'reviews.manage', 'pay.view', 'pay.manage', 'reports.view', 'reports.monthly', 'compliance.view', 'audit.view', 'audit.system',
        'settings.business', 'inbox.manage', 'storage.manage'],
    // Runs several stores for the owner: day-to-day hiring and staff of those stores only.
    'area_manager' => ['candidates.view', 'candidates.edit', 'candidates.decide', 'vacancies.manage', 'employees.view', 'employees.edit',
        'reviews.view', 'reviews.manage', 'reports.view', 'compliance.view'],
    // Runs one store: the same, for that store.
    'manager' => ['candidates.view', 'candidates.edit', 'candidates.decide', 'vacancies.manage', 'employees.view', 'employees.edit',
        'reviews.view', 'reviews.manage', 'reports.view', 'compliance.view'],
    // Front counter: captures walk-in CVs for their store. Cannot move candidates on or see staff.
    'assistant' => ['candidates.view', 'candidates.edit'],
    // Bookkeeper: pay day for all stores. No CVs, reviews or settings.
    'payroll' => ['stores.all', 'employees.view', 'pay.view', 'pay.manage', 'reports.monthly'],
];

/** What IT support may read in the activity log: sign-ins, logins, settings and maintenance. Never candidate or staff entries. */
const SECURITY_ACTIONS = ['login', 'logout', 'pin', 'push', 'user', 'user_delete', 'store', 'store_delete', 'settings', 'denied', 'system', 'password'];

function perms_of(string $role): array
{
    return ROLE_PERMS[$role] ?? [];
}

function can(array $u, string $perm): bool
{
    return in_array($perm, perms_of($u['role'] ?? ''), true);
}

function need(array $u, $perm): void
{
    foreach ((array)$perm as $p) if (can($u, $p)) return;
    fail('Your role does not allow this', 403);
}

/** Stores a user may see: null means all stores. */
function store_ids(array $u): ?array
{
    if (can($u, 'stores.all')) return null;
    if (($u['role'] ?? '') === 'area_manager') return array_map('intval', $u['stores'] ?? []);
    return isset($u['store_id']) && $u['store_id'] !== null ? [(int)$u['store_id']] : [];
}

function current_user(): ?array
{
    if (empty($_SESSION['uid'])) return null;
    // Re-read every request so a disabled account or changed role takes effect immediately.
    $u = row('SELECT id, name, email, role, store_id FROM users WHERE id = ? AND active = 1', [$_SESSION['uid']]);
    if (!$u) return null;
    $u = ints($u, ['id', 'store_id']);
    $u['stores'] = $u['role'] === 'area_manager' ? array_map('intval', array_column(rows('SELECT store_id FROM user_stores WHERE user_id = ?', [$u['id']]), 'store_id')) : [];
    $u['perms'] = perms_of($u['role']);
    return $u;
}

/** Full access to the business data (the store owner). */
function is_owner(array $u): bool
{
    return ($u['role'] ?? '') === 'owner';
}

function can_store(array $u, $storeId): bool
{
    $ids = store_ids($u);
    return $ids === null || in_array((int)$storeId, $ids, true);
}

function require_store(array $u, $storeId): void
{
    if (!can_store($u, $storeId)) fail('You do not have access to this store', 403);
}

/** Destructive actions ask for the signed-in user's password again. */
function confirm_password(array $u): void
{
    $h = row('SELECT password_hash FROM users WHERE id = ?', [$u['id']]);
    if (!$h || !password_verify((string)(body()['confirm_password'] ?? ''), $h['password_hash'])) {
        audit(null, 'denied', 'Wrong password on a protected action');
        fail('Password is incorrect', 403);
    }
}

function require_user(): array
{
    $u = current_user();
    if (!$u) fail('Not signed in', 401);
    return $u;
}

function audit(?int $candidateId, string $action, string $detail): void
{
    q(
        'INSERT INTO activity (candidate_id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [$candidateId, $_SESSION['uid'] ?? null, $action, mb_substr($detail, 0, 1000), client_ip(), now()]
    );
}

function touch_candidate(int $id): void
{
    q('UPDATE candidates SET updated_at = ? WHERE id = ?', [now(), $id]);
}

function setting(string $key, $default = null)
{
    $r = row('SELECT value FROM settings WHERE name = ?', [$key]);
    return $r ? $r['value'] : $default;
}

function storage_dir(): string
{
    $dir = rtrim(config()['storage_dir'], '/\\');
    if (!is_dir($dir) && !mkdir($dir, 0750, true)) fail('Upload folder could not be created', 500);
    $guard = $dir . '/.htaccess';
    if (!is_file($guard)) {
        file_put_contents($guard, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
    }
    return $dir;
}

/** Schema works on both MySQL (Hostinger) and SQLite (local testing). */
function schema(string $driver): array
{
    $pk = $driver === 'sqlite' ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY';
    $fk = $driver === 'sqlite' ? 'INTEGER' : 'INT UNSIGNED';
    $tail = $driver === 'sqlite' ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        "CREATE TABLE IF NOT EXISTS users (
            id $pk, name VARCHAR(120) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
            password_hash VARCHAR(255) NOT NULL, role VARCHAR(20) NOT NULL DEFAULT 'owner', store_id $fk NULL,
            active TINYINT NOT NULL DEFAULT 1, ics_token VARCHAR(64) NULL, created_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS stores (
            id $pk, slug VARCHAR(60) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL,
            phone VARCHAR(40) NOT NULL DEFAULT '', email VARCHAR(190) NOT NULL DEFAULT '', address VARCHAR(255) NOT NULL DEFAULT '',
            active TINYINT NOT NULL DEFAULT 1, created_at DATETIME NULL)$tail",
        "CREATE TABLE IF NOT EXISTS vacancies (
            id $pk, store_id $fk NOT NULL, title VARCHAR(160) NOT NULL, employment_type VARCHAR(60) NOT NULL DEFAULT 'Full-time',
            status VARCHAR(20) NOT NULL DEFAULT 'open', closing_date DATE NULL, description TEXT NULL,
            salary INT NULL, shift_start VARCHAR(5) NOT NULL DEFAULT '', shift_end VARCHAR(5) NOT NULL DEFAULT '',
            weekends TINYINT NOT NULL DEFAULT 0, licence_required VARCHAR(20) NOT NULL DEFAULT '', created_at DATETIME NOT NULL,
            FOREIGN KEY (store_id) REFERENCES stores(id))$tail",
        "CREATE TABLE IF NOT EXISTS candidates (
            id $pk, store_id $fk NOT NULL, vacancy_id $fk NULL,
            first_name VARCHAR(100) NOT NULL DEFAULT '', last_name VARCHAR(100) NOT NULL DEFAULT '',
            email VARCHAR(190) NOT NULL DEFAULT '', phone VARCHAR(40) NOT NULL DEFAULT '',
            id_type VARCHAR(20) NOT NULL DEFAULT 'sa_id', id_number VARCHAR(40) NOT NULL DEFAULT '', nationality VARCHAR(80) NOT NULL DEFAULT '',
            source VARCHAR(80) NOT NULL DEFAULT '', source_detail VARCHAR(255) NOT NULL DEFAULT '',
            consent_given TINYINT NOT NULL DEFAULT 0, consent_method VARCHAR(60) NOT NULL DEFAULT '', consent_date DATE NULL,
            stage VARCHAR(20) NOT NULL DEFAULT 'applied', rating TINYINT NOT NULL DEFAULT 0, summary TEXT NULL,
            home_area VARCHAR(120) NOT NULL DEFAULT '', transport VARCHAR(30) NOT NULL DEFAULT '', commute_minutes SMALLINT NULL,
            transport_cost INT NULL, licence VARCHAR(20) NOT NULL DEFAULT '', availability VARCHAR(30) NOT NULL DEFAULT '',
            late_shift_ok VARCHAR(20) NOT NULL DEFAULT '', other_stores VARCHAR(255) NOT NULL DEFAULT '',
            stage_changed_at DATETIME NULL, hired_at DATETIME NULL, closed_at DATETIME NULL, close_reason VARCHAR(255) NOT NULL DEFAULT '',
            origin VARCHAR(20) NOT NULL DEFAULT 'manual', auto_review TEXT NULL,
            possible_hire TINYINT NOT NULL DEFAULT 0, pool_consent TINYINT NOT NULL DEFAULT 0, pool_until DATE NULL, pool_note VARCHAR(255) NOT NULL DEFAULT '',
            purged TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
            FOREIGN KEY (store_id) REFERENCES stores(id), FOREIGN KEY (vacancy_id) REFERENCES vacancies(id) ON DELETE SET NULL)$tail",
        "CREATE TABLE IF NOT EXISTS checks (
            id $pk, candidate_id $fk NOT NULL, check_key VARCHAR(40) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending',
            notes TEXT NULL, checked_by $fk NULL, checked_at DATETIME NOT NULL,
            UNIQUE (candidate_id, check_key), FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS documents (
            id $pk, candidate_id $fk NOT NULL, kind VARCHAR(30) NOT NULL, original_name VARCHAR(255) NOT NULL,
            stored_name VARCHAR(80) NOT NULL, mime VARCHAR(120) NOT NULL, size INT NOT NULL, sha256 CHAR(64) NOT NULL,
            uploaded_by $fk NULL, uploaded_at DATETIME NOT NULL, archived_at DATETIME NULL,
            FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS activity (
            id $pk, candidate_id $fk NULL, user_id $fk NULL, action VARCHAR(30) NOT NULL, detail TEXT NULL,
            ip VARCHAR(45) NOT NULL DEFAULT '', created_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS login_attempts (id $pk, ip VARCHAR(45) NOT NULL, attempted_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS settings (name VARCHAR(60) NOT NULL PRIMARY KEY, value TEXT NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS inbox_items (
            id $pk, message_hash CHAR(64) NOT NULL UNIQUE, message_id VARCHAR(255) NOT NULL DEFAULT '', from_email VARCHAR(190) NOT NULL DEFAULT '',
            subject VARCHAR(255) NOT NULL DEFAULT '', received_at DATETIME NULL, candidate_id $fk NULL, status VARCHAR(20) NOT NULL,
            mail_state VARCHAR(20) NOT NULL DEFAULT 'inbox', error VARCHAR(255) NOT NULL DEFAULT '', created_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS employees (
            id $pk, store_id $fk NOT NULL, candidate_id $fk NULL, employee_no VARCHAR(40) NOT NULL DEFAULT '',
            first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL, id_number VARCHAR(40) NOT NULL DEFAULT '',
            phone VARCHAR(40) NOT NULL DEFAULT '', email VARCHAR(190) NOT NULL DEFAULT '', position VARCHAR(120) NOT NULL DEFAULT '',
            start_date DATE NULL, end_date DATE NULL, status VARCHAR(20) NOT NULL DEFAULT 'active', home_area VARCHAR(120) NOT NULL DEFAULT '',
            transport VARCHAR(30) NOT NULL DEFAULT '', notes TEXT NULL, source VARCHAR(20) NOT NULL DEFAULT 'manual',
            pay_type VARCHAR(20) NOT NULL DEFAULT 'monthly', pay_rate INT NULL, bank_name VARCHAR(60) NOT NULL DEFAULT '',
            account_holder VARCHAR(120) NOT NULL DEFAULT '', account_no_enc TEXT NULL, account_last4 VARCHAR(4) NOT NULL DEFAULT '',
            branch_code VARCHAR(10) NOT NULL DEFAULT '', account_type VARCHAR(20) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
            FOREIGN KEY (store_id) REFERENCES stores(id))$tail",
        "CREATE TABLE IF NOT EXISTS pay_runs (
            id $pk, period CHAR(7) NOT NULL, employee_id $fk NOT NULL, base_cents BIGINT NULL, hours DECIMAL(6,2) NULL,
            paid_cents BIGINT NULL, paid_at DATETIME NULL, paid_by $fk NULL,
            reference VARCHAR(60) NOT NULL DEFAULT '', note VARCHAR(255) NOT NULL DEFAULT '', created_at DATETIME NOT NULL,
            UNIQUE (period, employee_id), FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS pay_items (
            id $pk, period CHAR(7) NOT NULL, employee_id $fk NOT NULL, kind VARCHAR(20) NOT NULL, label VARCHAR(120) NOT NULL DEFAULT '',
            amount_cents BIGINT NOT NULL, consent_note VARCHAR(255) NOT NULL DEFAULT '', created_by $fk NULL, created_at DATETIME NOT NULL,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS monthly_reports (
            id $pk, period CHAR(7) NOT NULL UNIQUE, data TEXT NOT NULL, created_by VARCHAR(20) NOT NULL DEFAULT 'auto', created_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS notifications (
            id $pk, user_id $fk NULL, kind VARCHAR(30) NOT NULL, title VARCHAR(200) NOT NULL, body TEXT NULL, link VARCHAR(120) NOT NULL DEFAULT '',
            dedupe_key VARCHAR(80) NOT NULL UNIQUE, created_at DATETIME NOT NULL, read_at DATETIME NULL)$tail",
        "CREATE TABLE IF NOT EXISTS events (
            id $pk, user_id $fk NOT NULL, title VARCHAR(160) NOT NULL, starts_at DATETIME NOT NULL, ends_at DATETIME NULL, all_day TINYINT NOT NULL DEFAULT 0,
            location VARCHAR(160) NOT NULL DEFAULT '', notes TEXT NULL, kind VARCHAR(20) NOT NULL DEFAULT 'meeting', store_id $fk NULL,
            candidate_id $fk NULL, employee_id $fk NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS notebook (
            id $pk, user_id $fk NOT NULL, title VARCHAR(160) NOT NULL DEFAULT '', body TEXT NULL, pinned TINYINT NOT NULL DEFAULT 0,
            color VARCHAR(20) NOT NULL DEFAULT '', created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS user_devices (
            id $pk, user_id $fk NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE, label VARCHAR(120) NOT NULL DEFAULT '', pin_hash VARCHAR(255) NOT NULL,
            failed TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL, last_used DATETIME NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS public_hits (id $pk, ip VARCHAR(45) NOT NULL, kind VARCHAR(20) NOT NULL, hit_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS push_subs (
            id $pk, user_id $fk NOT NULL, endpoint TEXT NOT NULL, endpoint_hash CHAR(64) NOT NULL UNIQUE, p256dh VARCHAR(120) NOT NULL, auth VARCHAR(60) NOT NULL,
            label VARCHAR(120) NOT NULL DEFAULT '', created_at DATETIME NOT NULL, last_ok DATETIME NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS password_resets (id $pk, user_id $fk NOT NULL, code_hash VARCHAR(255) NOT NULL, expires_at DATETIME NOT NULL,
            attempts INT NOT NULL DEFAULT 0, used_at DATETIME NULL, created_at DATETIME NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS user_stores (user_id $fk NOT NULL, store_id $fk NOT NULL, PRIMARY KEY (user_id, store_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE)$tail",
        "CREATE TABLE IF NOT EXISTS user_prefs (user_id $fk NOT NULL PRIMARY KEY, prefs TEXT NOT NULL, updated_at DATETIME NOT NULL)$tail",
        "CREATE TABLE IF NOT EXISTS reviews (
            id $pk, employee_id $fk NOT NULL, review_date DATE NOT NULL, review_type VARCHAR(20) NOT NULL DEFAULT 'regular',
            scores TEXT NULL, overall DECIMAL(3,1) NULL, strengths TEXT NULL, improve TEXT NULL, goals TEXT NULL,
            next_review DATE NULL, reviewer_id $fk NULL, reviewer_name VARCHAR(120) NOT NULL DEFAULT '', source VARCHAR(20) NOT NULL DEFAULT 'app',
            created_at DATETIME NOT NULL,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE)$tail",
    ];
}
