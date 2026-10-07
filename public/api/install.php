<?php
// One-time setup: creates the tables, the three stores, the IT support (admin) login and the
// store owner's login. Locks itself once any login exists — delete this file after setup.
declare(strict_types=1);
date_default_timezone_set('Africa/Johannesburg');
require __DIR__ . '/lib/app.php';

header('X-Frame-Options: DENY');
$msg = '';
$ok = false;

try {
    $driver = config()['db_driver'];
    foreach (schema($driver) as $sql) db()->exec($sql);
    $hasOwner = (int)row('SELECT COUNT(*) AS n FROM users')['n'] > 0;
} catch (Throwable $e) {
    $hasOwner = false;
    $msg = 'Database connection failed: check api/config.php. (' . htmlspecialchars($e->getMessage()) . ')';
}

// IT support (admin) login, created automatically. Only a one-way bcrypt hash of the password is
// stored here; it cannot be turned back into the password. Change the password after the first sign-in.
const ADMIN_NAME = 'Wesley Sibanyoni';
const ADMIN_EMAIL = 'wesley.sibanyoni@gmail.com';
const ADMIN_HASH = '$2y$12$e84mP115rxvxeIh2zxttwe9LUKEUb3q7rhCTG1j6.IYofiPxENEZa';

if (!$msg && !$hasOwner && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $people = [[ADMIN_NAME, ADMIN_EMAIL, null, 'admin']];
    // admin_* = IT support, name/email/password = the store owner. Either may be left out, not both.
    foreach ([['owner', '']] as [$role, $pre]) {
        $name = str($_POST[$pre . 'name'] ?? '', 120);
        $email = strtolower(str($_POST[$pre . 'email'] ?? '', 190));
        $pass = (string)($_POST[$pre . 'password'] ?? '');
        if ($name === '' && $email === '' && $pass === '') continue;
        $who = 'store owner';
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) { $msg = "Enter a name and a valid email for the $who."; break; }
        if (strlen($pass) < 10) { $msg = "The $who password must be at least 10 characters."; break; }
        $people[] = [$name, $email, $pass, $role];
    }
    if (!$msg && count($people) === 2 && $people[0][1] === $people[1][1]) $msg = 'The store owner needs a different email address from IT support.';
    if (!$msg) {
        $stores = [
            ['greenstone', 'Cash Converters Greenstone', '011 452 3015', 'greenstone.online@cashconverters.co.za'],
            ['southgate', 'Cash Converters Southgate', '011 942 1240', 'southgate.online@cashconverters.co.za'],
            ['elgin', 'Cash Converters Elgin', '', ''],
        ];
        foreach ($stores as [$slug, $sname, $phone, $semail]) {
            if (!row('SELECT id FROM stores WHERE slug = ?', [$slug])) {
                q("INSERT INTO stores (slug, name, phone, email, address) VALUES (?, ?, ?, ?, '')", [$slug, $sname, $phone, $semail]);
            }
        }
        if (!row("SELECT name FROM settings WHERE name = 'retention_months'")) {
            q("INSERT INTO settings (name, value) VALUES ('retention_months', '12')");
        }
        foreach ($people as [$name, $email, $pass, $role]) {
            q('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)', [$name, $email, $pass === null ? ADMIN_HASH : password_hash($pass, PASSWORD_DEFAULT), $role, now()]);
        }
        storage_dir();
        $ok = true;
        $hasOwner = true;
    }
}
$v = fn(string $k, string $default = '') => htmlspecialchars((string)($_POST[$k] ?? $default));
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Recruitment Desk setup</title>
<style>
  :root { --bg:#f6f7f9; --card:#fff; --fg:#2b2b2b; --muted:#555; --border:#dedad3; --primary:#8b2232; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0b0b0c; --card:#151516; --fg:#f2f2f2; --muted:#a3a3a3; --border:#2c2c2e; --primary:#d0566a; } }
  body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, sans-serif; display:grid; place-items:center; min-height:100vh; padding:16px; box-sizing:border-box; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:24px; width:min(420px,100%); }
  h1 { font-size:1.3rem; margin:0 0 6px; } p { color:var(--muted); margin:0 0 16px; }
  label { display:grid; gap:4px; margin-bottom:12px; font-size:.9rem; font-weight:500; }
  fieldset { border:1px solid var(--border); border-radius:10px; padding:12px 14px 4px; margin:0 0 14px; }
  legend { font-weight:700; padding:0 6px; } .hint { font-size:.82rem; color:var(--muted); margin:-6px 0 10px; }
  input { font:inherit; padding:9px 11px; border:1px solid var(--border); border-radius:8px; background:var(--card); color:var(--fg); }
  button, a.btn { font:inherit; font-weight:600; background:var(--primary); color:#fff; border:0; border-radius:8px; padding:10px 16px; cursor:pointer; text-decoration:none; display:inline-block; }
  .err { color:#cc272e; margin-bottom:12px; }
</style>
</head>
<body>
<div class="card">
<?php if ($ok): ?>
  <h1>All set</h1>
  <p>The database is ready and the logins were created. For safety, delete <code>api/install.php</code> from the server now.</p>
  <a class="btn" href="../">Open the dashboard</a>
<?php elseif ($hasOwner): ?>
  <h1>Already installed</h1>
  <p>Logins already exist, so setup is locked. Delete <code>api/install.php</code> from the server.</p>
  <a class="btn" href="../">Open the dashboard</a>
<?php else: ?>
  <h1>Recruitment Desk setup</h1>
  <p>Create the first two logins. This page only works once.</p>
  <?php if ($msg): ?><div class="err"><?= $msg ?></div><?php endif; ?>
  <?php if (!str_starts_with($msg, 'Database')): ?>
  <form method="post">
    <fieldset><legend>IT support (admin)</legend>
      <p class="hint">Looks after the system: logins, stores, health checks. Cannot see CVs, staff records or pay.</p>
      <p><b><?= htmlspecialchars(ADMIN_NAME) ?></b><br><?= htmlspecialchars(ADMIN_EMAIL) ?><br><span class="hint">Created automatically with its preset password.</span></p>
    </fieldset>
    <fieldset><legend>Store owner (optional now)</legend>
      <p class="hint">Sees everything for all stores. You can also add this login later under Settings → Logins.</p>
      <label>Name<input name="name" value="<?= $v('name') ?>"></label>
      <label>Email (used to sign in)<input name="email" type="email" value="<?= $v('email') ?>"></label>
      <label>Password (10+ characters)<input name="password" type="password" minlength="10" autocomplete="new-password"></label>
    </fieldset>
    <button>Create logins</button>
  </form>
  <?php endif; ?>
<?php endif; ?>
</div>
</body>
</html>
