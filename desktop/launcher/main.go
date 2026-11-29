// Ground Control desktop launcher.
//
// One .exe that carries the built dashboard and a private copy of PHP. On start it unpacks them
// (first run, or after an update) to %LOCALAPPDATA%\GroundControl\app, keeps the database and
// uploads in %LOCALAPPDATA%\GroundControl\data, starts PHP's built-in server on 127.0.0.1 only,
// runs the scheduled jobs every 15 minutes, keeps a daily database backup and opens the
// dashboard. Closing the window stops everything; the data stays.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"time"
)

//go:embed payload.zip
var payload []byte

// Set at build time with -ldflags "-X main.version=...".
var version = "dev"

// A fixed port keeps the address the same every time, so the installed app, bookmarks and the
// signed-in session keep working.
const port = 47821

const keepBackups = 14

var (
	base, appDir, dataDir, phpExe, phpIni string
	logFile                               *os.File
)

func main() {
	noBrowser := flag.Bool("no-browser", false, "start the server without opening the dashboard")
	flag.Parse()
	fmt.Printf("Ground Control %s\n\n", version)

	url := fmt.Sprintf("http://127.0.0.1:%d/", port)
	if healthy() {
		fmt.Println("Ground Control is already running. Opening it...")
		if !*noBrowser {
			openBrowser(url)
		}
		time.Sleep(2 * time.Second)
		return
	}
	if err := run(url, *noBrowser); err != nil {
		fatal(err)
	}
}

func run(url string, noBrowser bool) error {
	if err := setupPaths(); err != nil {
		return err
	}
	if err := unpack(); err != nil {
		return fmt.Errorf("could not unpack the app: %w", err)
	}
	if err := writeConfig(); err != nil {
		return fmt.Errorf("could not write the settings: %w", err)
	}
	rotateLog(filepath.Join(dataDir, "logs", "server.log"))
	var err error
	logFile, err = os.OpenFile(filepath.Join(dataDir, "logs", "server.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer logFile.Close()
	logf("starting %s", version)

	if ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port)); err != nil {
		return fmt.Errorf("port %d is being used by another program, so Ground Control can't start. Restart the computer and try again", port)
	} else {
		ln.Close()
	}

	// PHP on Windows needs an OpenSSL config file to create keys (push notifications).
	if cnf := filepath.Join(appDir, "php", "extras", "ssl", "openssl.cnf"); fileExists(cnf) {
		os.Setenv("OPENSSL_CONF", cnf)
	}

	www := filepath.Join(appDir, "www")
	server := exec.Command(phpExe, "-c", phpIni, "-S", fmt.Sprintf("127.0.0.1:%d", port), "-t", www, filepath.Join(appDir, "router.php"))
	server.Dir = www
	server.Stdout, server.Stderr = logFile, logFile
	hideWindow(server)
	if err := server.Start(); err != nil {
		return fmt.Errorf("could not start PHP: %w", err)
	}
	exited := make(chan error, 1)
	go func() { exited <- server.Wait() }()

	stop := func() {
		if server.Process != nil {
			_ = server.Process.Kill()
		}
	}
	defer stop()

	// Wait for the server to answer.
	deadline := time.Now().Add(30 * time.Second)
	for !healthy() {
		select {
		case err := <-exited:
			return fmt.Errorf("PHP stopped while starting (%v). Details are in %s", err, filepath.Join(dataDir, "logs", "server.log"))
		case <-time.After(300 * time.Millisecond):
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("the dashboard did not start within 30 seconds. Details are in %s", filepath.Join(dataDir, "logs", "server.log"))
		}
	}

	installed := tool("status") == "installed"
	if installed {
		lockSetup()
		backup()
	}
	open := url
	if !installed {
		open = url + "api/install.php"
	}

	fmt.Println("Ground Control is running.")
	fmt.Println()
	fmt.Println("  Dashboard:  " + url)
	fmt.Println("  Your data:  " + dataDir)
	fmt.Println()
	fmt.Println("Keep this window open while you use the dashboard (you can minimise it).")
	fmt.Println("Closing it stops Ground Control. Your data is kept.")
	if !installed {
		fmt.Println()
		fmt.Println("First start: the setup page is opening. Create the logins there.")
	}
	if !noBrowser {
		openBrowser(open)
	}

	go jobs()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	select {
	case <-sig:
		logf("stopping")
		return nil
	case err := <-exited:
		return fmt.Errorf("the dashboard stopped unexpectedly (%v). Start Ground Control again; details are in %s", err, filepath.Join(dataDir, "logs", "server.log"))
	}
}

func setupPaths() error {
	base = os.Getenv("GROUND_CONTROL_HOME") // tests only
	if base == "" {
		root := os.Getenv("LOCALAPPDATA")
		if root == "" {
			var err error
			if root, err = os.UserConfigDir(); err != nil {
				return err
			}
		}
		base = filepath.Join(root, "GroundControl")
	}
	sum := sha256.Sum256(payload)
	appDir = filepath.Join(base, "app", version+"-"+hex.EncodeToString(sum[:])[:10])
	dataDir = filepath.Join(base, "data")
	for _, d := range []string{"files", "sessions", "tmp", "logs", "backups"} {
		if err := os.MkdirAll(filepath.Join(dataDir, d), 0o700); err != nil {
			return err
		}
	}
	name := "php"
	if runtime.GOOS == "windows" {
		name = "php.exe"
	}
	phpExe = filepath.Join(appDir, "php", name)
	phpIni = filepath.Join(dataDir, "php.ini")
	return nil
}

// unpack extracts the embedded app once per version; older versions are removed afterwards.
func unpack() error {
	if _, err := os.Stat(filepath.Join(appDir, ".complete")); err == nil {
		return nil
	}
	fmt.Println("Preparing Ground Control (first start after install or update)...")
	tmp := appDir + ".tmp"
	_ = os.RemoveAll(tmp)
	zr, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return err
	}
	for _, f := range zr.File {
		dest := filepath.Join(tmp, filepath.FromSlash(f.Name))
		if !strings.HasPrefix(dest, tmp+string(os.PathSeparator)) {
			return fmt.Errorf("bad path in package: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(dest, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return err
		}
		if err := extract(f, dest); err != nil {
			return err
		}
	}
	if err := os.WriteFile(filepath.Join(tmp, ".complete"), []byte(version), 0o644); err != nil {
		return err
	}
	_ = os.RemoveAll(appDir)
	if err := os.Rename(tmp, appDir); err != nil {
		return err
	}
	if old, _ := filepath.Glob(filepath.Join(base, "app", "*")); old != nil {
		for _, o := range old {
			if o != appDir {
				_ = os.RemoveAll(o)
			}
		}
	}
	return nil
}

func extract(f *zip.File, dest string) error {
	r, err := f.Open()
	if err != nil {
		return err
	}
	defer r.Close()
	mode := os.FileMode(0o644)
	if f.Mode()&0o111 != 0 {
		mode = 0o755
	}
	w, err := os.OpenFile(dest, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(w, r); err != nil {
		w.Close()
		return err
	}
	return w.Close()
}

// writeConfig writes api/config.php and php.ini for this computer's folders on every start.
func writeConfig() error {
	slash := func(p string) string { return filepath.ToSlash(p) }
	phpStr := func(s string) string {
		return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(s) + "'"
	}
	cfg := "<?php\n// Written by the Ground Control desktop launcher on every start. Do not edit.\nreturn [\n" +
		"    'db_driver' => 'sqlite',\n" +
		"    'db_host' => '', 'db_name' => '', 'db_user' => '', 'db_pass' => '',\n" +
		"    'sqlite_path' => " + phpStr(slash(filepath.Join(dataDir, "ground-control.sqlite"))) + ",\n" +
		"    'storage_dir' => " + phpStr(slash(filepath.Join(dataDir, "files"))) + ",\n" +
		"    'max_upload_mb' => 8,\n" +
		"    'session_hours' => 8,\n];\n"
	if err := os.WriteFile(filepath.Join(appDir, "www", "api", "config.php"), []byte(cfg), 0o600); err != nil {
		return err
	}

	q := func(p string) string { return `"` + slash(p) + `"` }
	var ini strings.Builder
	ini.WriteString("; Written by the Ground Control desktop launcher on every start.\n")
	if runtime.GOOS == "windows" {
		ini.WriteString("extension_dir=" + q(filepath.Join(appDir, "php", "ext")) + "\n")
		for _, e := range []string{"mbstring", "fileinfo", "openssl", "pdo_sqlite", "sodium", "zip"} {
			ini.WriteString("extension=" + e + "\n")
		}
	}
	ini.WriteString(strings.Join([]string{
		"date.timezone=Africa/Johannesburg",
		"default_charset=UTF-8",
		"memory_limit=256M",
		"max_execution_time=120",
		"upload_max_filesize=16M",
		"post_max_size=24M",
		"max_file_uploads=20",
		"allow_url_fopen=On",
		"expose_php=Off",
		"display_errors=Off",
		"display_startup_errors=Off",
		"log_errors=On",
		"error_log=" + q(filepath.Join(dataDir, "logs", "php-errors.log")),
		"zend.exception_ignore_args=On",
		"session.save_path=" + q(filepath.Join(dataDir, "sessions")),
		"session.use_strict_mode=1",
		"session.gc_maxlifetime=28800",
		"upload_tmp_dir=" + q(filepath.Join(dataDir, "tmp")),
		"sys_temp_dir=" + q(filepath.Join(dataDir, "tmp")),
		"openssl.cafile=" + q(filepath.Join(appDir, "php", "cacert.pem")),
		"curl.cainfo=" + q(filepath.Join(appDir, "php", "cacert.pem")),
	}, "\n") + "\n")
	return os.WriteFile(phpIni, []byte(ini.String()), 0o600)
}

func healthy() bool {
	c := http.Client{Timeout: 2 * time.Second}
	res, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/api/index.php?r=health", port))
	if err != nil {
		return false
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 200))
	return res.StatusCode == 200 && bytes.Contains(b, []byte(`"ok":true`))
}

// tool runs desktop/tool.php with the app's PHP and returns its output.
func tool(args ...string) string {
	cmd := exec.Command(phpExe, append([]string{"-c", phpIni, filepath.Join(appDir, "tool.php")}, args...)...)
	cmd.Dir = appDir
	cmd.Stderr = logFile
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil {
		logf("tool %v: %v %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// lockSetup removes the one-time setup page once a login exists, as the README asks on Hostinger.
func lockSetup() {
	p := filepath.Join(appDir, "www", "api", "install.php")
	if _, err := os.Stat(p); err == nil {
		if err := os.Remove(p); err == nil {
			logf("setup page removed")
		}
	}
}

// backup keeps one copy of the database per day, newest keepBackups days.
func backup() {
	dir := filepath.Join(dataDir, "backups")
	dest := filepath.Join(dir, "ground-control-"+time.Now().Format("2006-01-02")+".sqlite")
	if _, err := os.Stat(dest); err == nil {
		return
	}
	if tool("backup", filepath.ToSlash(dest)) == "ok" {
		logf("backup written: %s", dest)
	}
	files, _ := filepath.Glob(filepath.Join(dir, "ground-control-*.sqlite"))
	sort.Strings(files)
	for len(files) > keepBackups {
		_ = os.Remove(files[0])
		files = files[1:]
	}
}

// jobs replaces Hostinger's cron job: api/cron.php every 15 minutes, plus the daily backup.
func jobs() {
	cron := func() {
		cmd := exec.Command(phpExe, "-c", phpIni, filepath.Join(appDir, "www", "api", "cron.php"))
		cmd.Dir = filepath.Join(appDir, "www", "api")
		cmd.Stdout, cmd.Stderr = logFile, logFile
		hideWindow(cmd)
		if err := cmd.Run(); err != nil {
			logf("cron: %v", err)
		}
	}
	time.Sleep(time.Minute)
	for {
		if tool("status") == "installed" {
			lockSetup()
			cron()
			backup()
		}
		time.Sleep(15 * time.Minute)
	}
}

func rotateLog(p string) {
	if st, err := os.Stat(p); err == nil && st.Size() > 10<<20 {
		_ = os.Rename(p, p+".old")
	}
}

func logf(format string, args ...any) {
	if logFile != nil {
		fmt.Fprintf(logFile, "[%s] launcher: %s\n", time.Now().Format("2006-01-02 15:04:05"), fmt.Sprintf(format, args...))
	}
}

func fatal(err error) {
	logf("error: %v", err)
	fmt.Println()
	fmt.Println("Ground Control could not start:")
	fmt.Println("  " + err.Error())
	fmt.Println()
	fmt.Println("Press Enter to close this window.")
	_, _ = fmt.Scanln()
	os.Exit(1)
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}
