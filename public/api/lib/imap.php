<?php
// Minimal IMAP client over a TLS socket. Written in plain PHP so it does not depend on the
// php-imap extension (removed from PHP 8.4 core and not always enabled on shared hosting).
// Supports exactly what the CV importer needs: LOGIN, LIST, CREATE, SELECT, UID SEARCH,
// UID FETCH, UID MOVE (with COPY/STORE/EXPUNGE fallback) and LOGOUT.
declare(strict_types=1);

final class ImapError extends RuntimeException {}

final class Imap
{
    /** @var resource */
    private $fp;
    private int $tag = 0;
    public array $caps = [];

    public function __construct(string $host, int $port, string $secure = 'ssl', int $timeout = 20)
    {
        $scheme = $secure === 'ssl' ? 'ssl' : 'tcp';
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
        $fp = @stream_socket_client("$scheme://$host:$port", $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) throw new ImapError("Could not connect to $host:$port ($errstr)");
        stream_set_timeout($fp, $timeout);
        $this->fp = $fp;
        $greeting = $this->readLine();
        if (!str_starts_with($greeting, '* OK')) throw new ImapError('Unexpected greeting from mail server');
        $this->capability();
    }

    public function __destruct()
    {
        if (is_resource($this->fp)) @fclose($this->fp);
    }

    private function readLine(): string
    {
        $line = fgets($this->fp);
        if ($line === false) {
            $meta = stream_get_meta_data($this->fp);
            throw new ImapError($meta['timed_out'] ? 'Mail server timed out' : 'Mail server closed the connection');
        }
        return $line;
    }

    private function readBytes(int $n): string
    {
        $buf = '';
        while (strlen($buf) < $n) {
            $chunk = fread($this->fp, min(65536, $n - strlen($buf)));
            if ($chunk === false || $chunk === '') throw new ImapError('Mail server closed the connection mid-message');
            $buf .= $chunk;
        }
        return $buf;
    }

    /**
     * Sends a command and collects untagged responses until the tagged reply.
     * Each response is ['line' => text with literals replaced by {#n}, 'literals' => [...]].
     */
    private function cmd(string $command): array
    {
        $tag = 'A' . (++$this->tag);
        fwrite($this->fp, "$tag $command\r\n");
        $responses = [];
        $current = null;
        while (true) {
            $line = $this->readLine();
            if ($current === null) $current = ['line' => '', 'literals' => []];
            if (preg_match('/\{(\d+)\}\r\n$/', $line, $m)) {
                $current['line'] .= substr($line, 0, -strlen($m[0])) . '{#' . count($current['literals']) . '}';
                $current['literals'][] = $this->readBytes((int)$m[1]);
                continue; // the response continues on the next line
            }
            $current['line'] .= rtrim($line, "\r\n");
            if (str_starts_with($current['line'], "$tag ")) {
                $status = substr($current['line'], strlen($tag) + 1);
                if (!str_starts_with($status, 'OK')) {
                    throw new ImapError(trim(preg_replace('/^(NO|BAD)\s*(\[[^\]]*\])?/', '', $status)) ?: 'Mail server refused the request');
                }
                return $responses;
            }
            $responses[] = $current;
            $current = null;
        }
    }

    public static function quote(string $s): string
    {
        if (preg_match('/[\r\n\0]/', $s)) throw new ImapError('Invalid characters');
        return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $s) . '"';
    }

    private static function mailbox(string $utf8): string
    {
        return self::quote(mb_convert_encoding($utf8, 'UTF7-IMAP', 'UTF-8'));
    }

    public function capability(): array
    {
        foreach ($this->cmd('CAPABILITY') as $r) {
            if (str_starts_with($r['line'], '* CAPABILITY ')) $this->caps = explode(' ', strtoupper(substr($r['line'], 13)));
        }
        return $this->caps;
    }

    public function has(string $cap): bool
    {
        return in_array(strtoupper($cap), $this->caps, true);
    }

    public function login(string $user, string $pass): void
    {
        $this->cmd('LOGIN ' . self::quote($user) . ' ' . self::quote($pass));
        $this->capability(); // servers often advertise more after login (e.g. MOVE, X-GM-EXT-1)
    }

    /** @return array<int, array{name: string, flags: string[]}> */
    public function listFolders(): array
    {
        $out = [];
        foreach ($this->cmd('LIST "" "*"') as $r) {
            if (!preg_match('/^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (.+)$/i', $r['line'], $m)) continue;
            $raw = $m[2];
            if (preg_match('/^\{#(\d+)\}$/', $raw, $lm)) $raw = $r['literals'][(int)$lm[1]];
            elseif ($raw[0] === '"') $raw = stripcslashes(substr($raw, 1, -1));
            $out[] = ['name' => mb_convert_encoding($raw, 'UTF-8', 'UTF7-IMAP'), 'flags' => preg_split('/\s+/', trim($m[1])) ?: []];
        }
        return $out;
    }

    /** Finds a special-use folder such as \Trash (Gmail calls it "[Gmail]/Bin" or "[Gmail]/Trash"). */
    public function specialFolder(string $flag): ?string
    {
        foreach ($this->listFolders() as $f) {
            if (in_array($flag, $f['flags'], true)) return $f['name'];
        }
        return null;
    }

    public function create(string $folder): void
    {
        foreach ($this->listFolders() as $f) if ($f['name'] === $folder) return;
        $this->cmd('CREATE ' . self::mailbox($folder));
    }

    public function select(string $folder): void
    {
        $this->cmd('SELECT ' . self::mailbox($folder));
    }

    /** @return int[] */
    public function search(string $criteria): array
    {
        $uids = [];
        foreach ($this->cmd('UID SEARCH ' . $criteria) as $r) {
            if (preg_match('/^\* SEARCH ?(.*)$/', $r['line'], $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) as $u) if ($u !== '') $uids[] = (int)$u;
            }
        }
        return $uids;
    }

    /** @return array<int, int> uid => size in bytes */
    public function sizes(array $uids): array
    {
        if (!$uids) return [];
        $out = [];
        foreach ($this->cmd('UID FETCH ' . implode(',', array_map('intval', $uids)) . ' (RFC822.SIZE)') as $r) {
            if (preg_match('/UID (\d+)/', $r['line'], $u) && preg_match('/RFC822\.SIZE (\d+)/', $r['line'], $s)) $out[(int)$u[1]] = (int)$s[1];
        }
        return $out;
    }

    /** Full raw message. BODY.PEEK leaves the message unread in Gmail. */
    public function fetchRaw(int $uid): ?string
    {
        foreach ($this->cmd("UID FETCH $uid (BODY.PEEK[])") as $r) {
            if (preg_match('/UID ' . $uid . '\b/', $r['line']) && $r['literals']) return $r['literals'][0];
        }
        return null;
    }

    /** A few headers only, to recognise messages already handled without downloading them. */
    public function fetchHeaders(int $uid): string
    {
        foreach ($this->cmd("UID FETCH $uid (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID DATE FROM SUBJECT AUTO-SUBMITTED)])") as $r) {
            if (preg_match('/UID ' . $uid . '\b/', $r['line']) && $r['literals']) return $r['literals'][0];
        }
        return '';
    }

    public function move(int $uid, string $dest): void
    {
        if ($this->has('MOVE')) {
            $this->cmd("UID MOVE $uid " . self::mailbox($dest));
            return;
        }
        $this->cmd("UID COPY $uid " . self::mailbox($dest));
        $this->cmd("UID STORE $uid +FLAGS.SILENT (\\Deleted)");
        $this->cmd($this->has('UIDPLUS') ? "UID EXPUNGE $uid" : 'EXPUNGE');
    }

    public function logout(): void
    {
        try { $this->cmd('LOGOUT'); } catch (ImapError $e) { /* already closing */ }
    }
}
