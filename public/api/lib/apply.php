<?php
// Public Apply page support: open jobs, and applications that land straight in the dashboard.
// No login. Protected by: a honeypot field, a minimum fill-in time, per-address rate limits,
// strict file checks, and required POPIA consent. The ?src= tag in the advert link records
// which job board or channel the applicant came from.
declare(strict_types=1);

require_once __DIR__ . '/cvreview.php';

const APPLY_SOURCES = [
    'linkedin' => 'LinkedIn', 'indeed' => 'Indeed', 'pnet' => 'PNet', 'careers24' => 'Careers24',
    'careerjunction' => 'CareerJunction', 'gumtree' => 'Gumtree', 'facebook' => 'Facebook', 'whatsapp' => 'WhatsApp',
    'sayouth' => 'SA Youth', 'essa' => 'Dept of Labour / ESSA', 'site' => 'Cash Converters careers page',
    'poster' => 'In-store poster', 'referral' => 'Staff referral', 'email' => 'Emailed to store',
];

/** Job-board senders recognised in emails (domain or "via X" in the sender name). */
const BOARD_SENDERS = [
    'indeed.com' => 'Indeed', 'indeedemail.com' => 'Indeed', 'linkedin.com' => 'LinkedIn', 'pnet.co.za' => 'PNet',
    'careers24.com' => 'Careers24', 'careerjunction.co.za' => 'CareerJunction', 'gumtree.co.za' => 'Gumtree',
    'sayouth.mobi' => 'SA Youth', 'labour.gov.za' => 'Dept of Labour / ESSA',
];

function board_from_sender(string $email, string $name): ?string
{
    $domain = strtolower(substr(strrchr($email, '@') ?: '', 1));
    foreach (BOARD_SENDERS as $d => $label) if ($domain === $d || str_ends_with($domain, ".$d")) return $label;
    if (preg_match('/\bvia (LinkedIn|Indeed|PNet|Careers24|CareerJunction|Gumtree)\b/i', $name, $m)) {
        foreach (BOARD_SENDERS as $label) if (strcasecmp($label, $m[1]) === 0) return $label;
    }
    return null;
}

function public_jobs(): array
{
    if (setting('apply_enabled', '1') !== '1') return ['open' => false, 'jobs' => [], 'stores' => []];
    $jobs = rows(
        "SELECT v.id, v.title, v.employment_type, v.description, v.closing_date, v.shift_start, v.shift_end, v.weekends, v.licence_required, s.id AS store_id, s.name AS store
         FROM vacancies v JOIN stores s ON s.id = v.store_id
         WHERE v.status = 'open' AND s.active = 1 AND (v.closing_date IS NULL OR v.closing_date >= ?) ORDER BY s.name, v.title", [date('Y-m-d')]
    );
    return [
        'open' => true,
        'jobs' => array_map(fn($j) => ints($j, ['id', 'store_id', 'weekends']), $jobs),
        'stores' => array_map(fn($r) => ints($r, ['id']), rows('SELECT id, name FROM stores WHERE active = 1 ORDER BY name')),
        'retention_months' => (int)setting('retention_months', 12),
        'form_token' => apply_token(),
    ];
}

/** Signed timestamp: the form must be at least 8 seconds old (bots submit instantly) and under 6 hours. */
function apply_token(): string
{
    require_once __DIR__ . '/inbox.php';
    $t = (string)time();
    return $t . '.' . substr(hash_hmac('sha256', $t, secret_key()), 0, 32);
}

function apply_token_ok(string $tok): bool
{
    require_once __DIR__ . '/inbox.php';
    [$t, $sig] = array_pad(explode('.', $tok, 2), 2, '');
    if (!ctype_digit($t) || !hash_equals(substr(hash_hmac('sha256', $t, secret_key()), 0, 32), $sig)) return false;
    $age = time() - (int)$t;
    return $age >= 8 && $age <= 6 * 3600;
}

function public_hit(string $kind, int $max, int $windowSec): void
{
    $ip = client_ip();
    $n = (int)row('SELECT COUNT(*) n FROM public_hits WHERE ip = ? AND kind = ? AND hit_at > ?', [$ip, $kind, date('Y-m-d H:i:s', time() - $windowSec)])['n'];
    if ($n >= $max) fail('Too many applications from this connection. Please try again later.', 429);
    q('INSERT INTO public_hits (ip, kind, hit_at) VALUES (?, ?, ?)', [$ip, $kind, now()]);
    if (random_int(1, 50) === 1) q('DELETE FROM public_hits WHERE hit_at < ?', [date('Y-m-d H:i:s', time() - 86400 * 2)]);
}

function public_apply(): array
{
    if (setting('apply_enabled', '1') !== '1') fail('Online applications are closed at the moment.', 403);
    $p = $_POST;
    // Bots fill every field, including the hidden "website" one, and submit instantly.
    if (!empty($p['website']) || !apply_token_ok((string)($p['form_token'] ?? ''))) fail('Please wait a few seconds and press Send again.', 400);
    public_hit('apply', 5, 3600);

    $first = str($p['first_name'] ?? '', 100); $last = str($p['last_name'] ?? '', 100);
    $email = strtolower(str($p['email'] ?? '', 190)); $phone = str($p['phone'] ?? '', 40);
    if ($first === '' || $last === '') fail('Please enter your first name and surname.');
    if ($email === '' && $phone === '') fail('Please give a phone number or email so we can contact you.');
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) fail('That email address looks wrong.');
    if ($phone !== '' && !preg_match('/^[+\d][\d\s()-]{8,}$/', $phone)) fail('That phone number looks wrong.');
    if (empty($p['consent'])) fail('Please tick the box to agree that we may use your information for this application.');

    $vac = !empty($p['vacancy_id']) ? row("SELECT * FROM vacancies WHERE id = ? AND status = 'open'", [(int)$p['vacancy_id']]) : null;
    if (!empty($p['vacancy_id']) && !$vac) fail('Sorry, that job is no longer open.');
    $storeId = $vac ? (int)$vac['store_id'] : (int)($p['store_id'] ?? 0);
    if (!row('SELECT id FROM stores WHERE id = ? AND active = 1', [$storeId])) fail('Please choose a store.');

    $file = $_FILES['cv'] ?? null;
    if (!$file || $file['error'] !== UPLOAD_ERR_OK) fail('Please attach your CV (PDF or Word, up to ' . (config()['max_upload_mb'] ?? 8) . ' MB).');
    if ($file['size'] > (int)(config()['max_upload_mb'] ?? 8) * 1048576) fail('Your CV file is too large.');
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'], true)) fail('Please upload your CV as PDF, Word or a photo.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: '';
    if (!in_array($mime, UPLOAD_TYPES[$ext], true)) fail('That file does not look like a real ' . strtoupper($ext) . '.');

    $src = APPLY_SOURCES[strtolower((string)($p['src'] ?? ''))] ?? 'Apply page';
    $content = (string)file_get_contents($file['tmp_name']);
    $text = cv_text($content, $mime, $file['name']);
    $found = cv_extract($text, (string)($p['message'] ?? ''));
    $existing = $email !== '' ? row('SELECT * FROM candidates WHERE purged = 0 AND email = ? ORDER BY id DESC LIMIT 1', [$email]) : null;
    $review = cv_review($text, $found, $vac, $existing ? ["{$existing['first_name']} {$existing['last_name']} (#{$existing['id']}, {$existing['stage']})"] : []);
    $t = now();
    $transport = one_of($p['transport'] ?? '', TRANSPORT);
    $idNo = preg_replace('/\D/', '', (string)($p['id_number'] ?? ''));

    $pdo = db();
    $pdo->beginTransaction();
    if ($existing && $existing['stage'] !== 'hired') {
        $cid = (int)$existing['id'];
        q('UPDATE candidates SET auto_review = ?, updated_at = ? WHERE id = ?', [json_encode($review), $t, $cid]);
        audit($cid, 'apply', "Applied again online via $src" . ($vac ? " for {$vac['title']}" : ''));
    } else {
        q('INSERT INTO candidates (store_id, vacancy_id, first_name, last_name, email, phone, id_type, id_number, nationality, source, source_detail,
              consent_given, consent_method, consent_date, stage, rating, summary, home_area, transport, commute_minutes, availability, late_shift_ok, licence,
              origin, auto_review, created_at, updated_at, stage_changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            $storeId, $vac['id'] ?? null, $first, $last, $email, $phone, 'sa_id', $idNo ?: $found['id_number'], '',
            $src, mb_substr('Applied online' . (!empty($p['src']) ? ' via link tagged “' . str($p['src'], 30) . '”' : ''), 0, 255),
            'Online application form', substr($t, 0, 10), 'applied', str($p['message'] ?? '', 3000), str($p['home_area'] ?? '', 120), $transport,
            isset($p['commute_minutes']) && $p['commute_minutes'] !== '' ? max(0, min(600, (int)$p['commute_minutes'])) : null,
            one_of($p['availability'] ?? '', AVAILABILITY), one_of($p['late_shift_ok'] ?? '', LATE_OK), $found['licence'] ?: '',
            'apply', json_encode($review), $t, $t, $t,
        ]);
        $cid = (int)$pdo->lastInsertId();
        audit($cid, 'apply', "Applied online via $src" . ($vac ? " for {$vac['title']}" : '') . ' — first review ' . ($review['score'] ?? '?') . '/100');
    }
    $stored = bin2hex(random_bytes(20)) . '.bin';
    if (!move_uploaded_file($file['tmp_name'], storage_dir() . '/' . $stored)) { $pdo->rollBack(); fail('Could not save your CV. Please try again.', 500); }
    q('INSERT INTO documents (candidate_id, kind, original_name, stored_name, mime, size, sha256, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)',
        [$cid, 'cv', mb_substr(preg_replace('/[^\w .()\-]+/u', '_', basename($file['name'])), 0, 200), $stored, $mime, (int)$file['size'], hash('sha256', $content), $t]);
    q("INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key, created_at) VALUES (NULL, 'apply', ?, ?, ?, ?, ?)",
        ["New application: $first $last", ($vac ? $vac['title'] : 'General application') . " · via $src", "#/candidates/$cid", 'apply-' . $cid . '-' . bin2hex(random_bytes(6)), $t]);
    $pdo->commit();
    try {
        require_once __DIR__ . '/push.php';
        $storeShort = trim(str_ireplace('Cash Converters', '', row('SELECT name FROM stores WHERE id = ?', [$storeId])['name'] ?? ''));
        push_notify('New application', ($vac ? $vac['title'] : 'General application') . ($storeShort ? " · $storeShort" : '') . " · via $src", "#/candidates/$cid");
    } catch (Throwable $e) { error_log('[recruit] push: ' . $e->getMessage()); }

    // Optional “we received your CV” email with the POPIA notice (uses the connected Gmail).
    if ($email !== '' && setting('inbox_ack', '0') === '1') {
        try {
            require_once __DIR__ . '/inbox.php';
            send_acknowledgement(inbox_settings(), $email, $first, $vac, $storeId);
        } catch (Throwable $e) { error_log('[recruit] apply ack: ' . $e->getMessage()); }
    }
    $store = row('SELECT name FROM stores WHERE id = ?', [$storeId])['name'] ?? '';
    return ['ok' => true, 'store' => $store, 'job' => $vac['title'] ?? null];
}
