<?php
// Small MIME parser for incoming emails: headers, plain-text body and attachments.
// Handles multipart (nested), base64 / quoted-printable, RFC 2047 encoded headers,
// RFC 2231 filenames and forwarded messages (message/rfc822).
declare(strict_types=1);

function mime_decode_header(string $v): string
{
    if (!str_contains($v, '=?')) return trim($v);
    $d = function_exists('iconv_mime_decode') ? @iconv_mime_decode($v, ICONV_MIME_DECODE_CONTINUE_ON_ERROR, 'UTF-8') : false;
    if ($d === false) $d = mb_decode_mimeheader($v);
    return trim($d);
}

function mime_split(string $raw): array
{
    $pos = strpos($raw, "\r\n\r\n");
    $sep = 4;
    if ($pos === false) { $pos = strpos($raw, "\n\n"); $sep = 2; }
    if ($pos === false) return [$raw, ''];
    return [substr($raw, 0, $pos), substr($raw, $pos + $sep)];
}

function mime_headers(string $block): array
{
    $block = preg_replace("/\r?\n[ \t]+/", ' ', $block);
    $h = [];
    foreach (preg_split("/\r?\n/", $block) as $line) {
        if (!str_contains($line, ':')) continue;
        [$k, $v] = explode(':', $line, 2);
        $k = strtolower(trim($k));
        if (!isset($h[$k])) $h[$k] = trim($v); // first occurrence wins (e.g. Received is irrelevant here)
    }
    return $h;
}

/** "text/plain; charset=utf-8; name=..." → ['text/plain', ['charset' => 'utf-8', ...]] */
function mime_params(string $v): array
{
    $parts = preg_split('/;(?=(?:[^"]*"[^"]*")*[^"]*$)/', $v);
    $type = strtolower(trim(array_shift($parts)));
    $p = [];
    $continued = [];
    foreach ($parts as $part) {
        if (!str_contains($part, '=')) continue;
        [$k, $val] = explode('=', $part, 2);
        $k = strtolower(trim($k));
        $val = trim(trim($val), '"');
        if (preg_match('/^(.+?)\*(\d+)?\*?$/', $k, $m)) { // RFC 2231: filename*=UTF-8''..., filename*0*=...
            $continued[$m[1]][(int)($m[2] ?? 0)] = $val;
            continue;
        }
        $p[$k] = $val;
    }
    foreach ($continued as $k => $pieces) {
        ksort($pieces);
        $val = implode('', $pieces);
        if (preg_match("/^([\w-]+)'[^']*'(.*)$/", $val, $m)) {
            $val = rawurldecode($m[2]);
            if (strtolower($m[1]) !== 'utf-8') $val = @mb_convert_encoding($val, 'UTF-8', $m[1]) ?: $val;
        }
        $p[$k] = $val;
    }
    return [$type, $p];
}

function mime_to_utf8(string $s, string $charset): string
{
    $charset = strtolower($charset ?: 'utf-8');
    if ($charset === 'utf-8' || $charset === 'us-ascii') return mb_check_encoding($s, 'UTF-8') ? $s : mb_convert_encoding($s, 'UTF-8', 'ISO-8859-1');
    $out = @mb_convert_encoding($s, 'UTF-8', $charset);
    return $out !== false ? $out : mb_convert_encoding($s, 'UTF-8', 'ISO-8859-1');
}

function mime_body_decode(string $body, string $enc): string
{
    $enc = strtolower(trim($enc));
    if ($enc === 'base64') return (string)base64_decode(preg_replace('/\s+/', '', $body));
    if ($enc === 'quoted-printable') return quoted_printable_decode($body);
    return $body;
}

/**
 * @return array{headers: array, from_name: string, from_email: string, subject: string, date: ?string,
 *               message_id: string, text: string, attachments: array<int, array{filename: string, mime: string, content: string}>}
 */
function mime_parse(string $raw): array
{
    [$hb, $body] = mime_split($raw);
    $h = mime_headers($hb);
    $out = ['text' => '', 'html' => '', 'attachments' => []];
    mime_walk($h, $body, $out, 0);

    $from = mime_decode_header($h['from'] ?? '');
    $fromName = ''; $fromEmail = '';
    if (preg_match('/^\s*"?([^"<]*?)"?\s*<([^>]+)>/', $from, $m)) { $fromName = trim($m[1]); $fromEmail = trim($m[2]); }
    elseif (filter_var(trim($from), FILTER_VALIDATE_EMAIL)) $fromEmail = trim($from);

    $text = $out['text'];
    if (trim($text) === '' && $out['html'] !== '') $text = html_to_text($out['html']);
    if (!empty($out['forwarded'])) $text .= "\n\n--- Forwarded message ---\n" . $out['forwarded'];
    $ts = isset($h['date']) ? strtotime($h['date']) : false;

    return [
        'headers' => $h,
        'from_name' => $fromName,
        'from_email' => strtolower($fromEmail),
        'subject' => mime_decode_header($h['subject'] ?? ''),
        'date' => $ts ? date('Y-m-d H:i:s', $ts) : null,
        'message_id' => trim($h['message-id'] ?? ''),
        'text' => trim($text),
        'attachments' => $out['attachments'],
    ];
}

function mime_walk(array $h, string $body, array &$out, int $depth): void
{
    if ($depth > 8) return; // guard against hostile nesting
    [$type, $p] = mime_params($h['content-type'] ?? 'text/plain');
    [$disp, $dp] = mime_params($h['content-disposition'] ?? '');
    $enc = $h['content-transfer-encoding'] ?? '7bit';

    if (str_starts_with($type, 'multipart/') && !empty($p['boundary'])) {
        $b = preg_quote($p['boundary'], '/');
        $chunks = preg_split("/\r?\n?--$b(?:--)?[ \t]*\r?\n?/", $body);
        array_shift($chunks); // preamble
        foreach ($chunks as $chunk) {
            if (trim($chunk) === '') continue;
            [$ph, $pb] = mime_split($chunk);
            mime_walk(mime_headers($ph), $pb, $out, $depth + 1);
        }
        return;
    }
    if ($type === 'message/rfc822') { // forwarded email: pull its attachments and text too
        $inner = mime_body_decode($body, $enc);
        [$ih, $ib] = mime_split($inner);
        $sub = ['text' => '', 'html' => '', 'attachments' => []];
        mime_walk(mime_headers($ih), $ib, $sub, $depth + 1);
        $out['attachments'] = array_merge($out['attachments'], $sub['attachments']);
        $innerText = $sub['text'] !== '' ? $sub['text'] : ($sub['html'] !== '' ? html_to_text($sub['html']) : '');
        if ($innerText !== '') $out['forwarded'] = trim(($out['forwarded'] ?? '') . "\n" . $innerText);
        return;
    }

    $filename = $dp['filename'] ?? $p['name'] ?? '';
    $filename = $filename !== '' ? mime_decode_header($filename) : '';
    $content = mime_body_decode($body, $enc);

    if ($filename !== '' || $disp === 'attachment') {
        $out['attachments'][] = ['filename' => $filename ?: 'attachment', 'mime' => $type, 'content' => $content];
    } elseif ($type === 'text/plain' && $out['text'] === '') {
        $out['text'] = mime_to_utf8($content, $p['charset'] ?? 'utf-8');
    } elseif ($type === 'text/html' && $out['html'] === '') {
        $out['html'] = mime_to_utf8($content, $p['charset'] ?? 'utf-8');
    }
}

/** HTML email → readable plain text. Email HTML is never rendered in the app. */
function html_to_text(string $html): string
{
    $html = preg_replace('#<(script|style|head)[^>]*>.*?</\1>#is', '', $html);
    $html = preg_replace('#<(br|/p|/div|/tr|/li|/h\d)[^>]*>#i', "\n", $html);
    $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $text = preg_replace("/[ \t\x{00A0}]+/u", ' ', $text);
    return trim(preg_replace("/\n\s*\n+/", "\n\n", $text));
}
