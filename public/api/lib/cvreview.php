<?php
// Rule-based first review of a CV. No AI and no external services: text is pulled out of
// the PDF/Word file on this server and checked against simple, explainable rules.
// The result is a sorting aid; the owner makes every decision.
declare(strict_types=1);

const RETAIL_SKILLS = [
    'retail', 'sales', 'cashier', 'till', 'customer service', 'cash handling', 'cash up', 'cash-up', 'stock', 'merchandis',
    'pawn', 'second-hand', 'second hand', 'valuation', 'valuator', 'buyer', 'jewellery', 'electronics', 'point of sale', 'pos',
    'shop', 'store', 'supervisor', 'manager', 'team leader', 'loans', 'credit', 'admin', 'computer literate', 'excel',
];
const STOPWORDS = ['with', 'from', 'that', 'this', 'will', 'have', 'your', 'about', 'their', 'into', 'goods', 'daily', 'other', 'must'];

/** Text from a PDF, DOCX or DOC file; '' when the file is a scan or unreadable. */
function cv_text(string $content, string $mime, string $filename): string
{
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    try {
        if ($ext === 'docx' || str_contains($mime, 'officedocument')) return docx_text($content);
        if ($ext === 'pdf' || $mime === 'application/pdf') return pdf_text($content);
        if ($ext === 'doc') return doc_text($content);
    } catch (Throwable $e) {
        error_log('[recruit] cv_text: ' . $e->getMessage());
    }
    return '';
}

function docx_text(string $content): string
{
    if (!class_exists('ZipArchive')) return '';
    $tmp = tempnam(sys_get_temp_dir(), 'cv');
    file_put_contents($tmp, $content);
    $zip = new ZipArchive();
    $text = '';
    if ($zip->open($tmp) === true) {
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        if ($xml !== false && strlen($xml) < 20_000_000) {
            $xml = preg_replace(['#</w:p>#', '#<w:tab/>#', '#<w:br/>#'], ["\n", ' ', "\n"], $xml);
            $text = html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
        }
    }
    @unlink($tmp);
    return clean_text($text);
}

/** Old binary .doc: pull out runs of readable text. Rough, but good enough for keywords. */
function doc_text(string $content): string
{
    $u16 = @mb_convert_encoding($content, 'UTF-8', 'UTF-16LE');
    preg_match_all('/[\p{L}\p{N}][\p{L}\p{N} .,@()\/:+\'-]{3,}/u', (string)$u16, $a);
    preg_match_all('/[A-Za-z0-9][A-Za-z0-9 .,@()\/:+\'-]{3,}/', $content, $b);
    return clean_text(implode("\n", array_merge($a[0] ?? [], $b[0] ?? [])));
}

/**
 * Basic PDF text extraction: inflates content streams and reads text-showing operators.
 * Uses ToUnicode maps for the hex-encoded text that Word/Google Docs exports produce.
 * Scanned PDFs (images) return little or no text, and the review then says so.
 */
function pdf_text(string $pdf): string
{
    if (strlen($pdf) > 20_000_000) return '';
    preg_match_all('#<<(.*?)>>\s*stream\r?\n(.*?)\r?\nendstream#s', $pdf, $m, PREG_SET_ORDER);
    $streams = [];
    foreach ($m as $s) {
        $data = $s[2];
        if (str_contains($s[1], '/FlateDecode')) {
            $inflated = @gzuncompress($data);
            if ($inflated === false) $inflated = @gzinflate(substr($data, 2));
            if ($inflated === false) continue;
            $data = $inflated;
        } elseif (preg_match('#/Filter#', $s[1])) {
            continue; // images (DCT, JBIG2…) or filters we do not handle
        }
        $streams[] = $data;
    }
    // Merge every ToUnicode map in the file (good enough for keyword matching).
    $map = [];
    foreach ($streams as $st) {
        if (!str_contains($st, 'begincmap')) continue;
        if (preg_match_all('#beginbfchar(.*?)endbfchar#s', $st, $bc)) {
            foreach ($bc[1] as $block) {
                preg_match_all('#<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>#', $block, $pairs, PREG_SET_ORDER);
                foreach ($pairs as $p) $map[strtoupper($p[1])] = utf16hex($p[2]);
            }
        }
        if (preg_match_all('#beginbfrange(.*?)endbfrange#s', $st, $br)) {
            foreach ($br[1] as $block) {
                preg_match_all('#<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>#', $block, $ranges, PREG_SET_ORDER);
                foreach ($ranges as $r) {
                    $len = strlen($r[1]);
                    $lo = hexdec($r[1]); $hi = hexdec($r[2]); $dst = hexdec($r[3]);
                    if ($hi - $lo > 2000) continue;
                    for ($c = $lo; $c <= $hi; $c++) {
                        $map[strtoupper(str_pad(dechex($c), $len, '0', STR_PAD_LEFT))] = mb_chr($dst + ($c - $lo), 'UTF-8') ?: '';
                    }
                }
            }
        }
    }
    $out = '';
    foreach ($streams as $st) {
        if (!preg_match('/\b(BT|Tj|TJ)\b/', $st) || str_contains($st, 'begincmap')) continue;
        if (!preg_match_all('#\[(.*?)\]\s*TJ|(\((?:\\\\.|[^\\\\)])*\)|<[0-9A-Fa-f\s]+>)\s*(?:Tj|\'|")|(T\*|Td|TD|Tm|ET)#s', $st, $ops, PREG_SET_ORDER)) continue;
        foreach ($ops as $op) {
            if (!empty($op[3])) { $out .= $op[3] === 'Td' ? ' ' : "\n"; continue; }
            $chunk = $op[1] !== '' ? $op[1] : $op[2];
            preg_match_all('#\((?:\\\\.|[^\\\\)])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?#s', $chunk, $parts);
            foreach ($parts[0] as $p) {
                if ($p[0] === '(') $out .= pdf_literal(substr($p, 1, -1));
                elseif ($p[0] === '<') $out .= pdf_hex(preg_replace('/\s+/', '', substr($p, 1, -1)), $map);
                elseif ((float)$p < -200) $out .= ' '; // large negative kerning = word gap
            }
        }
        $out .= "\n";
    }
    return clean_text($out);
}

function utf16hex(string $hex): string
{
    return (string)@mb_convert_encoding((string)hex2bin(strlen($hex) % 2 ? "0$hex" : $hex), 'UTF-8', 'UTF-16BE');
}

function pdf_literal(string $s): string
{
    $s = preg_replace_callback('#\\\\([0-7]{1,3}|.)#s', function ($m) {
        $c = $m[1];
        if (ctype_digit($c)) return chr(octdec($c));
        return ['n' => "\n", 'r' => '', 't' => ' ', 'b' => '', 'f' => ''][$c] ?? $c;
    }, $s);
    return mb_check_encoding($s, 'UTF-8') ? $s : mb_convert_encoding($s, 'UTF-8', 'Windows-1252');
}

function pdf_hex(string $hex, array $map): string
{
    if ($map) {
        $hex = strtoupper($hex);
        foreach ([4, 2] as $w) { // two-byte (Identity-H) codes first, then one-byte
            if (strlen($hex) % $w) continue;
            $txt = ''; $hits = 0;
            foreach (str_split($hex, $w) as $code) { if (isset($map[$code])) { $txt .= $map[$code]; $hits++; } }
            if ($hits && $hits >= strlen($hex) / $w / 2) return $txt;
        }
    }
    $bin = (string)hex2bin(strlen($hex) % 2 ? $hex . '0' : $hex);
    return preg_match('/^[\x20-\x7E]+$/', $bin) ? $bin : '';
}

function clean_text(string $t): string
{
    $t = preg_replace("/[ \t\x{00A0}]+/u", ' ', $t);
    $t = preg_replace("/\n\s*\n+/", "\n", $t);
    return trim(mb_substr($t, 0, 60000));
}

function sa_id_valid(string $id): bool
{
    if (!preg_match('/^\d{13}$/', $id)) return false;
    $yy = (int)substr($id, 0, 2); $mm = (int)substr($id, 2, 2); $dd = (int)substr($id, 4, 2);
    $year = $yy > (int)date('y') ? 1900 + $yy : 2000 + $yy;
    if (!checkdate($mm, $dd, $year)) return false;
    $sum = 0;
    for ($i = 0; $i < 13; $i++) {
        $d = (int)$id[12 - $i];
        if ($i % 2 === 1) { $d *= 2; if ($d > 9) $d -= 9; }
        $sum += $d;
    }
    return $sum % 10 === 0;
}

/** Pulls contact details and facts out of CV text + email. */
function cv_extract(string $text, string $emailBody): array
{
    $all = $text . "\n" . $emailBody;
    $f = ['phone' => '', 'email' => '', 'id_number' => '', 'id_invalid' => '', 'matric' => false, 'licence' => '', 'years' => null, 'name' => ''];
    if (preg_match('/(?:\+27|\b0)[\s-]?[6-8]\d[\s-]?\d{3}[\s-]?\d{4}\b/', $all, $m)) $f['phone'] = preg_replace('/[^\d+]/', '', $m[0]);
    if (preg_match('/[\w.+-]+@[\w-]+\.[\w.-]+/', $text, $m)) $f['email'] = strtolower($m[0]);
    if (preg_match_all('/\b\d{13}\b/', preg_replace('/(\d)\s(?=\d)/', '$1', $all), $ids)) {
        foreach ($ids[0] as $id) { if (sa_id_valid($id)) { $f['id_number'] = $id; break; } $f['id_invalid'] = $id; }
        if ($f['id_number']) $f['id_invalid'] = '';
    }
    $f['matric'] = (bool)preg_match('/\b(matric|grade\s*12|nsc|national senior certificate|senior certificate)\b/i', $all);
    if (preg_match('/\b(?:code\s*(10|14|8)|code\s*(B|EB|C1|EC)|(?:driver\'?s?|driving)\s*licen[cs]e[^\n]{0,20}?\b(B|EB|C1|EC|8|10|14)\b)/i', $all, $m)) {
        $code = strtoupper($m[1] ?: ($m[2] ?: $m[3]));
        $f['licence'] = ['8' => 'B', '10' => 'C1', '14' => 'EC'][$code] ?? $code;
    } elseif (preg_match('/(?:driver\'?s?|driving)\s*licen[cs]e/i', $all)) {
        $f['licence'] = 'B';
    }
    if (preg_match_all('/(\d{1,2})\+?\s*(?:years?|yrs?)\b/i', $all, $y)) {
        $vals = array_map('intval', $y[1]);
        $vals = array_filter($vals, fn($v) => $v > 0 && $v < 45);
        if ($vals) $f['years'] = max($vals);
    }
    // A name is usually the first short line of a CV ("Thabo Nkosi" / "CURRICULUM VITAE OF THABO NKOSI").
    foreach (array_slice(preg_split("/\n/", $text), 0, 6) as $line) {
        $line = trim(preg_replace('/\b(curriculum vitae|cv|resume|résumé|of)\b[:\s]*/iu', '', $line));
        if (preg_match('/^[\p{Lu}][\p{L}\'-]+(?:\s+[\p{L}\'-]+){1,3}$/u', $line) && mb_strlen($line) <= 40) { $f['name'] = mb_convert_case($line, MB_CASE_TITLE); break; }
    }
    return $f;
}

/**
 * Scores the CV for a vacancy (or for general retail work when no vacancy is known).
 * @return array{score: int, fit: string, matched: string[], missing: string[], flags: array, found: array, readable: bool}
 */
function cv_review(string $text, array $found, ?array $vacancy, array $dupNames = []): array
{
    $lc = mb_strtolower($text);
    $readable = mb_strlen($text) > 60;
    $score = 0; $matched = []; $missing = []; $flags = [];

    if ($found['phone']) $score += 10; else $flags[] = ['level' => 'warning', 'text' => 'No phone number found'];
    if ($found['email']) $score += 5;
    if ($found['matric']) { $score += 15; $matched[] = 'Matric / Grade 12'; } else $missing[] = 'Matric not mentioned';
    if ($found['id_number']) $score += 5;
    if ($found['id_invalid']) $flags[] = ['level' => 'serious', 'text' => "ID number on CV ({$found['id_invalid']}) fails the check-digit test"];

    $skills = [];
    foreach (RETAIL_SKILLS as $k) if (str_contains($lc, $k)) $skills[] = $k;
    $score += min(30, count($skills) * 5);
    if ($skills) $matched[] = 'Experience: ' . implode(', ', array_slice($skills, 0, 8));
    else $missing[] = 'No retail, sales or cash-handling experience mentioned';

    if ($found['years'] !== null) {
        $score += $found['years'] >= 3 ? 15 : ($found['years'] >= 1 ? 8 : 0);
        $matched[] = "{$found['years']}+ years mentioned";
    }

    if ($vacancy) {
        $words = array_unique(array_filter(
            preg_split('/[^a-z]+/', strtolower($vacancy['title'] . ' ' . ($vacancy['description'] ?? ''))),
            fn($w) => strlen($w) > 4 && !in_array($w, STOPWORDS, true)
        ));
        $hits = array_values(array_filter($words, fn($w) => str_contains($lc, rtrim($w, 's'))));
        if ($words) $score += (int)round(20 * count($hits) / count($words));
        if ($hits) $matched[] = 'Matches the role: ' . implode(', ', array_slice($hits, 0, 8));
        if (!empty($vacancy['licence_required'])) {
            if ($found['licence']) { $score += 5; $matched[] = "Driver’s licence ({$found['licence']})"; }
            else $missing[] = "Role needs a {$vacancy['licence_required']} licence — not mentioned";
        }
    } else {
        $score += 10; // no role to compare against: do not penalise
    }

    if (!$readable) {
        $flags[] = ['level' => 'warning', 'text' => 'Could not read the CV text (probably a scan or photo). Open it and review manually.'];
    }
    foreach ($dupNames as $d) $flags[] = ['level' => 'serious', 'text' => "Applied before: $d"];

    $score = max(0, min(100, $score));
    $fit = !$readable ? 'unknown' : ($score >= 65 ? 'strong' : ($score >= 40 ? 'possible' : 'weak'));
    return [
        'score' => $readable ? $score : null, 'fit' => $fit, 'matched' => $matched, 'missing' => $missing, 'flags' => $flags,
        'found' => array_intersect_key($found, array_flip(['phone', 'email', 'matric', 'licence', 'years'])), 'readable' => $readable,
        'reviewed_at' => date('Y-m-d H:i:s'), 'rules_version' => 1,
    ];
}
