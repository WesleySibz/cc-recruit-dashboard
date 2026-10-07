<?php
// CV inbox: reads the owner's mailbox over IMAP (Gmail with an app password, or any IMAP
// mailbox), turns emailed CVs into candidates with a rule-based first review, and moves
// each handled email out of the inbox. Runs from cron.php every 15 minutes, or on demand.
declare(strict_types=1);

require_once __DIR__ . '/imap.php';
require_once __DIR__ . '/mime.php';
require_once __DIR__ . '/cvreview.php';
require_once __DIR__ . '/apply.php'; // job-board sender recognition

const INBOX_DEFAULTS = [
    'inbox_enabled' => '0', 'inbox_host' => 'imap.gmail.com', 'inbox_port' => '993', 'inbox_secure' => 'ssl',
    'inbox_user' => '', 'inbox_pass' => '', 'inbox_folder' => 'INBOX', 'inbox_match' => 'keywords',
    'inbox_after' => 'bin', 'inbox_label' => 'Recruitment Desk CVs', 'inbox_store' => '', 'inbox_days' => '30',
    'inbox_ack' => '0', 'smtp_host' => 'smtp.gmail.com', 'smtp_port' => '465',
    'inbox_last_run' => '', 'inbox_last_result' => '',
];
const CV_KEYWORDS = '/\b(cv|c\.v\.?|resume|résumé|curriculum|application|apply|applying|vacanc(y|ies)|position|job|employment|candidate)\b/iu';

function set_setting(string $name, string $value): void
{
    if (row('SELECT name FROM settings WHERE name = ?', [$name])) q('UPDATE settings SET value = ? WHERE name = ?', [$value, $name]);
    else q('INSERT INTO settings (name, value) VALUES (?, ?)', [$name, $value]);
}

function inbox_settings(): array
{
    $s = INBOX_DEFAULTS;
    foreach (rows("SELECT name, value FROM settings WHERE name LIKE 'inbox_%' OR name LIKE 'smtp_%'") as $r) $s[$r['name']] = $r['value'];
    return $s;
}

/** Settings safe to send to the browser: never the password. */
function inbox_public_settings(): array
{
    $s = inbox_settings();
    $s['has_password'] = $s['inbox_pass'] !== '';
    unset($s['inbox_pass']);
    $s['inbox_last_result'] = $s['inbox_last_result'] ? json_decode($s['inbox_last_result'], true) : null;
    return $s;
}

// ---- secret storage: the app password is encrypted with a key that lives in the private storage folder
function secret_key(): string
{
    $file = storage_dir() . '/.secret.key';
    if (!is_file($file)) {
        file_put_contents($file, random_bytes(SODIUM_CRYPTO_SECRETBOX_KEYBYTES));
        @chmod($file, 0600);
    }
    return (string)file_get_contents($file);
}

function encrypt_secret(string $plain): string
{
    $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
    return base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, secret_key()));
}

function decrypt_secret(string $stored): string
{
    $raw = base64_decode($stored, true);
    if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) return '';
    $out = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), secret_key());
    return $out === false ? '' : $out;
}

function inbox_connect(array $s): Imap
{
    if ($s['inbox_user'] === '' || $s['inbox_pass'] === '') throw new ImapError('Mailbox not set up yet');
    $imap = new Imap($s['inbox_host'], (int)$s['inbox_port'], $s['inbox_secure']);
    try {
        $imap->login($s['inbox_user'], decrypt_secret($s['inbox_pass']));
    } catch (ImapError $e) {
        throw new ImapError('Sign-in refused. For Gmail, use a 16-character app password, not the normal password. (' . $e->getMessage() . ')');
    }
    return $imap;
}

function message_key(string $headerBlock): array
{
    $h = mime_headers($headerBlock);
    $id = trim($h['message-id'] ?? '');
    $hash = hash('sha256', $id !== '' ? $id : (($h['date'] ?? '') . '|' . ($h['from'] ?? '') . '|' . ($h['subject'] ?? '')));
    return [$id, $hash, $h];
}

/** Checks the mailbox and imports new CVs. Safe to call from cron and the "Check now" button. */
function inbox_run(int $limit = 15): array
{
    $s = inbox_settings();
    $result = ['checked' => 0, 'imported' => 0, 'updated' => 0, 'skipped' => 0, 'errors' => [], 'at' => now()];
    $lock = fopen(storage_dir() . '/inbox.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) { $result['errors'][] = 'Another check is already running'; return $result; }

    try {
        $imap = inbox_connect($s);
        $imap->select($s['inbox_folder']);
        $days = max(1, min(365, (int)$s['inbox_days']));
        if ($imap->has('X-GM-EXT-1')) {
            // Gmail search: let Gmail narrow it to emails with Word/PDF attachments (and CV-ish words in keyword mode).
            $q = "has:attachment {filename:pdf filename:docx filename:doc} newer_than:{$days}d";
            if ($s['inbox_match'] === 'keywords') $q .= ' {cv resume curriculum application applying vacancy position job}';
            $uids = $imap->search('X-GM-RAW ' . Imap::quote($q));
            if (setting('inbox_jobboards', '1') === '1') {
                // Job boards often email a link to the CV instead of attaching it: look for their application emails too.
                $boards = 'from:(indeed.com OR indeedemail.com OR linkedin.com OR pnet.co.za OR careers24.com OR careerjunction.co.za OR gumtree.co.za OR sayouth.mobi)';
                $uids = array_values(array_unique(array_merge($uids, $imap->search('X-GM-RAW ' . Imap::quote("$boards newer_than:{$days}d {application applied applicant candidate}")))));
            }
        } else {
            $uids = $imap->search('SINCE ' . date('j-M-Y', time() - $days * 86400));
        }
        sort($uids);
        $sizes = $imap->sizes(array_slice($uids, 0, 200));
        $trash = null;

        foreach ($uids as $uid) {
            if ($result['imported'] + $result['updated'] >= $limit) break;
            $result['checked']++;
            [$msgId, $hash, $hh] = message_key($imap->fetchHeaders($uid));
            $seen = row('SELECT * FROM inbox_items WHERE message_hash = ?', [$hash]);
            if ($seen && $seen['status'] !== 'imported') { $result['skipped']++; continue; } // not a CV / no attachment / declined before
            if (stripos($hh['auto-submitted'] ?? 'no', 'no') !== 0) { $result['skipped']++; continue; } // auto-replies, bounces
            if (($sizes[$uid] ?? 0) > 25 * 1024 * 1024) { inbox_mark_skipped($hash, $msgId, 'Email larger than 25 MB'); $result['skipped']++; continue; }

            if (!$seen) {
                $raw = $imap->fetchRaw($uid);
                if ($raw === null) continue;
                $outcome = inbox_import_message($raw, $msgId, $hash, $s);
                if ($outcome === 'skipped') { $result['skipped']++; continue; }
                $result[$outcome]++;
                $seen = row('SELECT * FROM inbox_items WHERE message_hash = ?', [$hash]);
            }
            // Move the email out of the inbox (also retries a move that failed on an earlier run).
            if ($seen && $seen['mail_state'] === 'inbox' && $s['inbox_after'] !== 'keep') {
                try {
                    if ($s['inbox_after'] === 'bin') {
                        $trash ??= $imap->specialFolder('\\Trash') ?? throw new ImapError('Could not find the Bin/Trash folder');
                        $imap->move($uid, $trash);
                        $state = 'bin';
                    } else {
                        $imap->create($s['inbox_label']);
                        $imap->move($uid, $s['inbox_label']);
                        $state = 'label';
                    }
                    q('UPDATE inbox_items SET mail_state = ?, error = ? WHERE id = ?', [$state, '', $seen['id']]);
                } catch (ImapError $e) {
                    q('UPDATE inbox_items SET error = ? WHERE id = ?', [mb_substr($e->getMessage(), 0, 255), $seen['id']]);
                    $result['errors'][] = 'Imported but could not move an email: ' . $e->getMessage();
                }
            }
        }
        $imap->logout();
    } catch (Throwable $e) {
        $result['errors'][] = $e instanceof ImapError ? $e->getMessage() : 'Unexpected error while checking mail';
        if (!$e instanceof ImapError) error_log('[recruit] inbox: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
    set_setting('inbox_last_run', $result['at']);
    set_setting('inbox_last_result', json_encode($result));
    if ($result['imported'] > 0) {
        try {
            require_once __DIR__ . '/push.php';
            push_notify($result['imported'] . ' new CV' . ($result['imported'] > 1 ? 's' : '') . ' from email', 'Open Candidates to review them', '#/candidates');
        } catch (Throwable $e) { error_log('[recruit] push: ' . $e->getMessage()); }
    }
    if ($result['imported'] || $result['updated']) {
        audit(null, 'email_import', "Checked mail: {$result['imported']} new candidate(s), {$result['updated']} new CV(s) for existing candidates");
    }
    return $result;
}

function inbox_mark_skipped(string $hash, string $msgId, string $why): void
{
    if (!row('SELECT id FROM inbox_items WHERE message_hash = ?', [$hash])) {
        q("INSERT INTO inbox_items (message_hash, message_id, status, mail_state, error, created_at) VALUES (?, ?, 'skipped', 'inbox', ?, ?)", [$hash, $msgId, $why, now()]);
    }
}

/** @return string 'imported' | 'updated' | 'skipped' */
function inbox_import_message(string $raw, string $msgId, string $hash, array $s): string
{
    $m = mime_parse($raw);
    $board = board_from_sender($m['from_email'], $m['from_name']); // Indeed, LinkedIn, PNet… or null
    if ($m['from_email'] === '' || (!$board && preg_match('/(mailer-daemon|no-?reply|postmaster)@/i', $m['from_email']))) {
        inbox_mark_skipped($hash, $msgId, 'Automated sender');
        return 'skipped';
    }
    // Keep only real PDF / Word files (checked by content, not just the name).
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $files = [];
    $maxBytes = (int)(config()['max_upload_mb'] ?? 8) * 1024 * 1024;
    foreach ($m['attachments'] as $a) {
        $ext = strtolower(pathinfo($a['filename'], PATHINFO_EXTENSION));
        if (!in_array($ext, ['pdf', 'doc', 'docx'], true) || strlen($a['content']) > $maxBytes || strlen($a['content']) < 200) continue;
        $real = $finfo->buffer($a['content']) ?: '';
        if (!in_array($real, UPLOAD_TYPES[$ext], true)) continue;
        $files[] = $a + ['ext' => $ext, 'real' => $real];
    }
    $isApplication = (bool)preg_match('/appl(y|ied|icant|ication)|candidate|\bcv\b|r[ée]sum[ée]/iu', $m['subject']);
    $linkOnly = !$files && $board && $isApplication && setting('inbox_jobboards', '1') === '1';
    if (!$files && !$linkOnly) { inbox_mark_skipped($hash, $msgId, 'No PDF or Word attachment'); return 'skipped'; }
    if ($board && !$isApplication) { inbox_mark_skipped($hash, $msgId, "$board email that is not an application"); return 'skipped'; }

    $haystack = $m['subject'] . "\n" . mb_substr($m['text'], 0, 3000) . "\n" . implode(' ', array_column($files, 'filename'));
    if (!$board && $s['inbox_match'] === 'keywords' && !preg_match(CV_KEYWORDS, $haystack)) {
        inbox_mark_skipped($hash, $msgId, 'Does not look like a job application');
        return 'skipped';
    }

    // Main CV: prefer a file called CV/resume, then any PDF, then the first file.
    usort($files, fn($a, $b) => (int)preg_match('/cv|resume|curriculum/i', $b['filename']) <=> (int)preg_match('/cv|resume|curriculum/i', $a['filename'])
        ?: ($a['ext'] === 'pdf' ? -1 : 1) <=> ($b['ext'] === 'pdf' ? -1 : 1));
    $cvText = $files ? cv_text($files[0]['content'], $files[0]['real'], $files[0]['filename']) : '';
    $found = cv_extract($cvText, $m['text']);

    // Which role / store? Match open vacancy titles first, then store names, then the default store.
    $vacancy = null;
    foreach (rows("SELECT v.* FROM vacancies v JOIN stores s ON s.id = v.store_id WHERE v.status = 'open' AND s.active = 1 ORDER BY LENGTH(v.title) DESC") as $v) {
        if (stripos($haystack, $v['title']) !== false) { $vacancy = $v; break; }
    }
    $storeId = $vacancy ? (int)$vacancy['store_id'] : 0;
    if (!$storeId) {
        foreach (rows('SELECT id, name FROM stores WHERE active = 1') as $st) {
            $short = trim(str_ireplace('cash converters', '', $st['name']));
            if ($short !== '' && stripos($haystack, $short) !== false) { $storeId = (int)$st['id']; break; }
        }
    }
    if (!$storeId) $storeId = (int)($s['inbox_store'] ?: (row('SELECT id FROM stores WHERE active = 1 ORDER BY id LIMIT 1')['id'] ?? 0));
    if (!$storeId) throw new RuntimeException('No active store to file CVs under');
    if (!$vacancy) {
        // Only one open role at that store? Then that is almost certainly what they applied for.
        $open = rows("SELECT * FROM vacancies WHERE store_id = ? AND status = 'open'", [$storeId]);
        if (count($open) === 1) $vacancy = $open[0];
    }

    $email = $m['from_email'];
    $links = [];
    if ($board) {
        // The sender is the job board, not the applicant: look for the applicant's own email and the link to their CV.
        $email = '';
        if (preg_match_all('/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/', $m['text'], $em)) {
            foreach ($em[0] as $e) { if (!board_from_sender($e, '')) { $email = strtolower($e); break; } }
        }
        if (preg_match_all('#https://[^\s<>"\)\]]+#i', $m['text'], $lm)) {
            foreach ($lm[0] as $u) {
                $h = strtolower((string)parse_url($u, PHP_URL_HOST));
                if (preg_match('/(indeed|linkedin|pnet|careers24|careerjunction|gumtree|sayouth|labour\.gov)/', $h) && !preg_match('/unsubscribe|settings|privacy|help/i', $u)) $links[] = $u;
                if (count($links) >= 3) break;
            }
        }
    }
    $phone = $found['phone'];
    $idNo = $found['id_number'];
    $existing = ($email !== '' || $idNo !== '') ? row(
        "SELECT * FROM candidates WHERE purged = 0 AND ((? <> '' AND email = ?) OR (? <> '' AND id_number = ?)) ORDER BY id DESC LIMIT 1",
        [$email, $email, $idNo, $idNo]
    ) : null;
    $dups = [];
    if ($existing) $dups[] = trim("{$existing['first_name']} {$existing['last_name']}") . " (#{$existing['id']}, {$existing['stage']})";
    $review = cv_review($cvText, $found, $vacancy, $dups);
    if ($linkOnly) {
        // No attachment: the CV is on the job board. Say so plainly instead of "could not read".
        $review['flags'] = array_values(array_filter($review['flags'], fn($f) => !str_contains($f['text'], 'Could not read')));
        $review['flags'][] = ['level' => 'warning', 'text' => "The CV is on $board. Open the link in the notes to read it, then upload it here if you continue."];
    }

    // Names: CV heading, then the subject line of a job-board email, then the sender name, then the address.
    $fromName = trim(preg_replace('/\s+via\s+\S+$/i', '', $m['from_name']));
    if ($board && strcasecmp($fromName, $board) === 0) $fromName = '';
    $subjectName = '';
    if ($board && preg_match('/(?:application from|applicant:|new applicant[:,]?|from)\s+([\p{Lu}][\p{L}\'-]+(?:\s+[\p{Lu}][\p{L}\'-]+){1,3})/u', $m['subject'], $sm)) $subjectName = $sm[1];
    elseif ($board && preg_match('/^([\p{Lu}][\p{L}\'-]+(?:\s+[\p{Lu}][\p{L}\'-]+){1,3})\s+(?:has\s+)?applied/u', $m['subject'], $sm)) $subjectName = $sm[1];
    elseif ($board && preg_match('/[-–:]\s*([\p{Lu}][\p{L}\'-]+(?:\s+[\p{Lu}][\p{L}\'-]+){1,3})\s*$/u', $m['subject'], $sm)) $subjectName = $sm[1];
    $name = $found['name'] ?: ($subjectName ?: ($fromName ?: ($email !== '' ? ucwords(str_replace(['.', '_', '-'], ' ', strstr($email, '@', true))) : "Applicant ($board)")));
    $parts = preg_split('/\s+/', trim($name));
    $first = mb_substr(array_shift($parts) ?: 'Unknown', 0, 100);
    $last = mb_substr(implode(' ', $parts) ?: '(from email)', 0, 100);
    $t = now();

    $pdo = db();
    $pdo->beginTransaction();
    try {
        if ($existing && !in_array($existing['stage'], ['hired'], true)) {
            $cid = (int)$existing['id'];
            q('UPDATE candidates SET auto_review = ?, updated_at = ? WHERE id = ?', [json_encode($review), $t, $cid]);
            $outcome = 'updated';
            audit($cid, 'email_import', "New CV received by email: “{$m['subject']}”");
        } else {
            q(
                'INSERT INTO candidates (store_id, vacancy_id, first_name, last_name, email, phone, id_type, id_number, nationality, source, source_detail,
                  consent_given, consent_method, consent_date, stage, rating, summary, licence, origin, auto_review, created_at, updated_at, stage_changed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $storeId, $vacancy['id'] ?? null, $first, $last, $email, $phone, 'sa_id', $idNo, '',
                    $board ?: 'Emailed to store', mb_substr(($board ? "Via $board" : "From {$email}") . " · “{$m['subject']}”", 0, 255),
                    $board ? "Applied via $board" : 'Emailed CV (applied voluntarily)', substr($m['date'] ?? $t, 0, 10), 'applied',
                    mb_substr(($links ? "View the application on $board:\n" . implode("\n", $links) . "\n\n" : '') . "Email message:\n" . $m['text'], 0, 4000),
                    $found['licence'] ?: '', 'email', json_encode($review), $t, $t, $t,
                ]
            );
            $cid = (int)$pdo->lastInsertId();
            $outcome = 'imported';
            audit($cid, 'email_import', ($board ? "Created from $board email" : 'Created from email') . " “{$m['subject']}” — first review: " . ($review['score'] === null ? 'could not read CV' : "{$review['score']}/100 ({$review['fit']})"));
        }
        foreach ($files as $i => $f) {
            $stored = bin2hex(random_bytes(20)) . '.bin';
            if (file_put_contents(storage_dir() . '/' . $stored, $f['content']) === false) throw new RuntimeException('Could not save attachment');
            q(
                'INSERT INTO documents (candidate_id, kind, original_name, stored_name, mime, size, sha256, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)',
                [$cid, $i === 0 ? 'cv' : 'other', mb_substr(preg_replace('/[^\w .()\-]+/u', '_', basename($f['filename'])), 0, 200), $stored, $f['real'], strlen($f['content']), hash('sha256', $f['content']), $t]
            );
        }
        q(
            "INSERT INTO inbox_items (message_hash, message_id, from_email, subject, received_at, candidate_id, status, mail_state, error, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'imported', 'inbox', '', ?)",
            [$hash, $msgId, $email, mb_substr($m['subject'], 0, 255), $m['date'] ?? $t, $cid, $t]
        );
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    if ($outcome === 'imported' && $s['inbox_ack'] === '1') {
        try { send_acknowledgement($s, $email, $first, $vacancy, $storeId); } catch (Throwable $e) { error_log('[recruit] ack: ' . $e->getMessage()); }
    }
    return $outcome;
}

/**
 * "Not a CV": puts the email back in the inbox (from the Bin or the label) and remembers not to import it again.
 * Returns a message describing what happened to the email.
 */
function inbox_return_email(array $item): string
{
    $s = inbox_settings();
    if ($item['mail_state'] === 'inbox') return 'The email is still in the inbox.';
    $imap = inbox_connect($s);
    $folder = $item['mail_state'] === 'bin' ? $imap->specialFolder('\\Trash') : $s['inbox_label'];
    if (!$folder) throw new ImapError('Could not find the folder the email was moved to');
    $imap->select($folder);
    $uids = $item['message_id'] !== '' ? $imap->search('HEADER Message-ID ' . Imap::quote($item['message_id'])) : [];
    if (!$uids) { $imap->logout(); return 'The email was no longer in the ' . ($item['mail_state'] === 'bin' ? 'Bin (emptied after 30 days)' : 'label') . '.'; }
    foreach ($uids as $u) $imap->move($u, $s['inbox_folder']);
    $imap->logout();
    return 'The email is back in the inbox.';
}

// ---- optional acknowledgement email (POPIA s18 notice) over SMTP with the same app password
function send_acknowledgement(array $s, string $to, string $first, ?array $vacancy, int $storeId): void
{
    $store = row('SELECT name FROM stores WHERE id = ?', [$storeId])['name'] ?? 'our store';
    $role = $vacancy ? " for the {$vacancy['title']} position" : '';
    $months = (int)setting('retention_months', 12);
    $body = "Hi $first,\r\n\r\nThank you for your application$role at $store. We have received your CV.\r\n\r\n"
        . "We will use your information only to consider you for work with us. With your permission we may verify your ID, "
        . "qualifications and references. If you are not successful we will delete your information after $months months.\r\n\r\n"
        . "You can ask to see or delete your information at any time by replying to this email.\r\n\r\nKind regards\r\n$store";
    smtp_send($s, $to, "Application received – $store", $body);
}

/** @param array<int, array{name: string, mime: string, content: string}> $attachments */
function smtp_send(array $s, string $to, string $subject, string $body, array $attachments = []): void
{
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) return;
    $fp = @stream_socket_client('ssl://' . $s['smtp_host'] . ':' . (int)$s['smtp_port'], $en, $es, 20);
    if (!$fp) throw new RuntimeException("SMTP connect failed: $es");
    stream_set_timeout($fp, 20);
    $read = function () use ($fp) { $r = ''; while (($l = fgets($fp)) !== false) { $r .= $l; if (isset($l[3]) && $l[3] === ' ') break; } return $r; };
    $say = function (string $c, string $expect) use ($fp, $read) { fwrite($fp, "$c\r\n"); $r = $read(); if (!str_starts_with($r, $expect)) throw new RuntimeException('SMTP: ' . trim($r)); };
    $read();
    $say('EHLO ' . (gethostname() ?: 'localhost'), '250');
    $say('AUTH LOGIN', '334');
    $say(base64_encode($s['inbox_user']), '334');
    $say(base64_encode(decrypt_secret($s['inbox_pass'])), '235');
    $say('MAIL FROM:<' . $s['inbox_user'] . '>', '250');
    $say("RCPT TO:<$to>", '250');
    $say('DATA', '354');
    $head = 'From: <' . $s['inbox_user'] . ">\r\nTo: <$to>\r\nSubject: =?UTF-8?B?" . base64_encode($subject) . "?=\r\n"
        . 'Date: ' . date('r') . "\r\nAuto-Submitted: auto-generated\r\nMIME-Version: 1.0\r\n";
    $text = "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($body));
    if ($attachments) {
        $b = 'b' . bin2hex(random_bytes(12));
        $msg = $head . "Content-Type: multipart/mixed; boundary=\"$b\"\r\n\r\n--$b\r\n$text";
        foreach ($attachments as $a) {
            $msg .= "--$b\r\nContent-Type: {$a['mime']}; name=\"{$a['name']}\"\r\nContent-Disposition: attachment; filename=\"{$a['name']}\"\r\n"
                . "Content-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($a['content']));
        }
        $msg .= "--$b--\r\n.";
    } else {
        $msg = $head . $text . '.';
    }
    $say($msg, '250');
    fwrite($fp, "QUIT\r\n");
    fclose($fp);
}
