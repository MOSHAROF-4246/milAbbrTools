package main

import (
	"archive/zip"
	"bytes"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

const (
	productName       = "Mil Abbr Tools"
	addinID           = "3d07f855-bbda-4d92-91d2-69a7a925bc58"
	catalogID         = "{A7C0B9E4-5B1F-4F9E-9A64-64EB42460001}"
	catalogShareName  = "MilAbbrCatalog"
	runtimePort       = 34781
	footerMagic       = "MILABBR_PAYLOAD!"
	footerSize        = 32
	footerSearchWindow = 16 * 1024 * 1024
	runValueRuntime   = "MilAbbrToolsRuntime"
	runValueRepair    = "MilAbbrToolsRepair"
	legacyRunValue    = "MilAbbrTools"
	webView2AppID     = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
	webView2Bootstrap = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
	taskStartup       = "Mil Abbr Tools Machine Repair - Startup"
	taskPeriodic      = "Mil Abbr Tools Machine Repair - 6H"
)

var (
	user32          = syscall.NewLazyDLL("user32.dll")
	procMessageBoxW = user32.NewProc("MessageBoxW")
)

const (
	MB_OK              = 0x00000000
	MB_YESNO           = 0x00000004
	MB_ICONINFORMATION = 0x00000040
	MB_ICONWARNING     = 0x00000030
	MB_ICONERROR       = 0x00000010
	IDYES              = 6
)

type appPaths struct {
	Base            string
	Web             string
	Data            string
	Runtime         string
	Launcher        string
	ManifestDir     string
	Manifest        string
	CatalogDir      string
	CatalogManifest string
	InstalledSetup  string
	Logs            string
	RepairLog       string
}

type healthPayload struct {
	Status           string `json:"status"`
	Version          string `json:"version"`
	CATrusted        bool   `json:"caTrusted"`
	CADaysRemaining  int    `json:"caDaysRemaining"`
	TLSDaysRemaining int    `json:"tlsDaysRemaining"`
}

func main() {
	args := os.Args[1:]
	if len(args) > 0 {
		switch strings.ToLower(args[0]) {
		case "--uninstall":
			if err := uninstall(true); err != nil {
				message("Uninstall Mil Abbr Tools", "Uninstall could not complete:\n\n"+err.Error(), MB_OK|MB_ICONERROR)
			}
			return
		case "--quiet-uninstall":
			if err := uninstall(false); err != nil {
				os.Exit(20)
			}
			return
		case "--status":
			showStatus()
			return
		case "--repair":
			repair(true)
			return
		case "--silent-repair":
			repair(false)
			return
		case "--machine-install":
			if len(args) < 2 {
				os.Exit(2)
			}
			if err := machineInstall(args[1]); err != nil {
				os.Exit(5)
			}
			return
		case "--machine-repair":
			if len(args) < 2 {
				os.Exit(2)
			}
			if err := machineRepair(args[1]); err != nil {
				os.Exit(5)
			}
			return
		case "--machine-uninstall":
			if err := machineUninstall(); err != nil {
				os.Exit(5)
			}
			return
		}
	}

	if isOfficeRunning() {
		message("Mil Abbr Tools Setup", "Please save your work and completely quit Microsoft Word and PowerPoint before installing Mil Abbr Tools.", MB_OK|MB_ICONWARNING)
		return
	}

	if message("Mil Abbr Tools Setup", "Install Mil Abbr Tools for this Windows user?\n\nSetup will configure the local runtime, HTTPS trust, Office Shared Folder catalog, WebView2 prerequisite, startup recovery, and repair support.", MB_YESNO|MB_ICONINFORMATION) != IDYES {
		return
	}

	if err := install(); err != nil {
		message("Mil Abbr Tools Setup", "Installation failed:\n\n"+err.Error(), MB_OK|MB_ICONERROR)
		return
	}

	message("Mil Abbr Tools", "Installation complete.\n\nOpen Microsoft Word or PowerPoint.\n\nIf this is the first time Mil Abbr has been acquired on this PC, Office may ask you to add it once from Add-ins > SHARED FOLDER. After that, the installer keeps the local runtime, trusted catalog, certificate trust, and startup recovery repaired automatically.", MB_OK|MB_ICONINFORMATION)
}

func paths() (appPaths, error) {
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		return appPaths{}, errors.New("LOCALAPPDATA is not available")
	}
	base := filepath.Join(local, "MilAbbrTools")
	p := appPaths{
		Base:            base,
		Web:             filepath.Join(base, "web"),
		Data:            filepath.Join(base, "data"),
		Runtime:         filepath.Join(base, "milabbr-runtime.exe"),
		Launcher:        filepath.Join(base, "milabbr-launcher.exe"),
		ManifestDir:     filepath.Join(base, "manifest"),
		Manifest:        filepath.Join(base, "manifest", "manifest-office-windows.xml"),
		CatalogDir:      filepath.Join(base, "Catalog"),
		CatalogManifest: filepath.Join(base, "Catalog", "MilAbbrTools.xml"),
		InstalledSetup:  filepath.Join(base, "MilAbbrTools-Setup.exe"),
		Logs:            filepath.Join(base, "logs"),
		RepairLog:       filepath.Join(base, "logs", "repair.log"),
	}
	return p, nil
}

func install() error {
	zr, version, err := openPayload()
	if err != nil {
		return err
	}
	p, err := paths()
	if err != nil {
		return err
	}

	_ = killRuntime()
	if err := os.MkdirAll(p.Base, 0755); err != nil {
		return fmt.Errorf("create install folder: %w", err)
	}
	if err := os.MkdirAll(p.Data, 0700); err != nil {
		return fmt.Errorf("create data folder: %w", err)
	}

	// Preserve data/certificates between upgrades, but replace executable app files.
	for _, dir := range []string{p.Web, p.ManifestDir, p.CatalogDir} {
		_ = os.RemoveAll(dir)
	}
	_ = os.Remove(p.Runtime)
	_ = os.Remove(p.Launcher)

	if err := extractPayload(zr, p.Base); err != nil {
		return fmt.Errorf("extract installer payload: %w", err)
	}

	self, err := os.Executable()
	if err == nil && !samePath(self, p.InstalledSetup) {
		if err := copyFile(self, p.InstalledSetup); err != nil {
			return fmt.Errorf("install setup/repair executable: %w", err)
		}
	}

	if !fileExists(p.Runtime) {
		return fmt.Errorf("runtime is missing after extraction: %s", p.Runtime)
	}
	if !fileExists(p.Launcher) {
		return fmt.Errorf("background launcher is missing after extraction: %s", p.Launcher)
	}
	if !fileExists(p.Manifest) {
		return fmt.Errorf("Office manifest is missing after extraction: %s", p.Manifest)
	}
	if !fileExists(p.CatalogManifest) {
		if err := copyFile(p.Manifest, p.CatalogManifest); err != nil {
			return fmt.Errorf("create Shared Folder manifest: %w", err)
		}
	}

	if !webView2Installed() {
		if err := installWebView2(); err != nil {
			return fmt.Errorf("Microsoft Edge WebView2 Runtime is required and could not be installed: %w", err)
		}
	}

	if err := runHiddenAndWait(p.Runtime, "--init-cert", "--data-dir", p.Data); err != nil {
		return fmt.Errorf("prepare local HTTPS identity: %w", err)
	}

	if err := ensureUserRegistration(p); err != nil {
		return err
	}

	// One normal UAC approval establishes the machine-level SMB share.
	// SECURITY: do not create a SYSTEM scheduled task that launches an executable
	// from the current user's writable LocalAppData directory. A missing SMB share
	// is repaired on demand with UAC instead.
	if err := runElevatedSelf(p.InstalledSetup, "--machine-install", p.CatalogDir); err != nil {
		return fmt.Errorf("configure local Shared Folder catalog: %w", err)
	}

	if err := writeUninstallInfo(p.InstalledSetup, p.Base, version); err != nil {
		return fmt.Errorf("register Windows uninstaller: %w", err)
	}
	_ = createStartMenuShortcuts(p.InstalledSetup)

	if err := startRuntimeIfNeeded(p); err != nil {
		return fmt.Errorf("start Mil Abbr runtime: %w", err)
	}
	if _, ok := readHealth(8 * time.Second); !ok {
		return fmt.Errorf("local runtime did not answer on https://localhost:%d", runtimePort)
	}

	appendRepairLog(p.RepairLog, "install completed; version="+version)
	return nil
}

func ensureUserRegistration(p appPaths) error {
	if !fileExists(p.CatalogManifest) && fileExists(p.Manifest) {
		if err := os.MkdirAll(p.CatalogDir, 0755); err != nil {
			return err
		}
		if err := copyFile(p.Manifest, p.CatalogManifest); err != nil {
			return err
		}
	}

	catalogURL := `\\` + computerName() + `\` + catalogShareName
	for _, ver := range officeRegistryVersions() {
		key := fmt.Sprintf(`HKCU\Software\Microsoft\Office\%s\WEF\TrustedCatalogs\%s`, ver, catalogID)
		if err := regAddString(key, "Id", catalogID); err != nil {
			return fmt.Errorf("register Office Trusted Catalog (%s): %w", ver, err)
		}
		if err := regAddString(key, "Url", catalogURL); err != nil {
			return fmt.Errorf("register Office Trusted Catalog URL (%s): %w", ver, err)
		}
		if err := regAddDWORD(key, "Flags", 1); err != nil {
			return fmt.Errorf("register Office Trusted Catalog flags (%s): %w", ver, err)
		}

		devKey := fmt.Sprintf(`HKCU\Software\Microsoft\Office\%s\WEF\Developer`, ver)
		_ = regDeleteValue(devKey, addinID)
		_ = regDeleteKey(devKey + `\` + addinID)
	}

	// Remove the legacy RC/development startup value so upgrades never launch
	// both the old console runtime and the hidden background launcher.
	_ = regDeleteValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, legacyRunValue)

	runtimeCmd := quoteCmd(p.Launcher) + " --serve --data-dir " + quoteCmd(p.Data) + " --web-dir " + quoteCmd(p.Web) + " --port " + strconv.Itoa(runtimePort)
	if err := regAddString(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRuntime, runtimeCmd); err != nil {
		return fmt.Errorf("register runtime startup: %w", err)
	}

	repairCmd := quoteCmd(p.InstalledSetup) + " --silent-repair"
	if err := regAddString(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRepair, repairCmd); err != nil {
		return fmt.Errorf("register self-repair startup: %w", err)
	}

	return nil
}

func repair(interactive bool) {
	p, err := paths()
	if err != nil {
		if interactive {
			message("Mil Abbr Tools Repair", err.Error(), MB_OK|MB_ICONERROR)
		}
		return
	}
	_ = os.MkdirAll(p.Logs, 0755)
	appendRepairLog(p.RepairLog, "repair started")

	if interactive && isOfficeRunning() {
		message("Mil Abbr Tools Repair", "Please save your work and completely quit Word and PowerPoint before repair, then run Repair again.", MB_OK|MB_ICONWARNING)
		appendRepairLog(p.RepairLog, "repair deferred because Office is running")
		return
	}

	if err := restoreCoreFilesIfNeeded(p); err != nil {
		appendRepairLog(p.RepairLog, "restore core files failed: "+err.Error())
		if interactive {
			message("Mil Abbr Tools Repair", "Repair could not restore the installed files:\n\n"+err.Error(), MB_OK|MB_ICONERROR)
		}
		return
	}

	if !webView2Installed() {
		if interactive {
			if err := installWebView2(); err != nil {
				appendRepairLog(p.RepairLog, "WebView2 repair failed: "+err.Error())
			} else {
				appendRepairLog(p.RepairLog, "WebView2 installed during repair")
			}
		} else {
			appendRepairLog(p.RepairLog, "WebView2 missing; interactive repair or Setup is required")
		}
	}

	_, healthyBefore := readHealth(700 * time.Millisecond)
	if interactive || !healthyBefore {
		_ = killRuntime()
		if fileExists(p.Runtime) {
			if err := runHiddenAndWait(p.Runtime, "--init-cert", "--data-dir", p.Data); err != nil {
				appendRepairLog(p.RepairLog, "certificate repair warning: "+err.Error())
			}
		}
	} else {
		appendRepairLog(p.RepairLog, "runtime already healthy; certificate lifecycle left to Runtime 26.3.0")
	}

	if err := ensureUserRegistration(p); err != nil {
		appendRepairLog(p.RepairLog, "user registration repair warning: "+err.Error())
	}

	// Recreating a Windows SMB share requires elevation. For public distribution,
	// never use a SYSTEM scheduled task whose action lives in user-writable
	// LocalAppData. Interactive Repair requests UAC only when the share is actually
	// missing; silent startup repair leaves the healthy machine configuration alone.
	if !catalogReachable(p) {
		if interactive {
			if err := runElevatedSelf(p.InstalledSetup, "--machine-repair", p.CatalogDir); err != nil {
				appendRepairLog(p.RepairLog, "catalog share repair failed: "+err.Error())
			} else if catalogReachable(p) {
				appendRepairLog(p.RepairLog, "catalog share repaired with user-approved elevation")
			} else {
				appendRepairLog(p.RepairLog, "catalog share repair completed but the share is still unreachable")
			}
		} else {
			appendRepairLog(p.RepairLog, "catalog share is missing; interactive Repair is required for admin repair")
		}
	}

	if err := startRuntimeIfNeeded(p); err != nil {
		appendRepairLog(p.RepairLog, "runtime start warning: "+err.Error())
	}

	h, healthy := readHealth(6 * time.Second)
	if healthy {
		appendRepairLog(p.RepairLog, fmt.Sprintf("repair complete; runtime=%s caTrusted=%v tlsDays=%d", h.Version, h.CATrusted, h.TLSDaysRemaining))
		if interactive {
			message("Mil Abbr Tools Repair", "Repair complete.\n\nRuntime, HTTPS identity, startup recovery, and Office Trusted Catalog registration are healthy. You can reopen Word and PowerPoint.", MB_OK|MB_ICONINFORMATION)
		}
	} else {
		appendRepairLog(p.RepairLog, "repair finished but runtime health check failed")
		if interactive {
			message("Mil Abbr Tools Repair", "Repair finished, but the local runtime is not responding. Use Check Mil Abbr Tools for diagnostics or run Setup again.", MB_OK|MB_ICONWARNING)
		}
	}
}

func restoreCoreFilesIfNeeded(p appPaths) error {
	required := []string{
		p.Runtime,
		p.Launcher,
		p.Manifest,
		p.CatalogManifest,
		filepath.Join(p.Web, "index.html"),
	}
	missing := false
	for _, f := range required {
		if !fileExists(f) {
			missing = true
			break
		}
	}
	if !missing {
		// Keep catalog manifest aligned with the stable installed manifest.
		if same, _ := filesEqual(p.Manifest, p.CatalogManifest); !same {
			return copyFile(p.Manifest, p.CatalogManifest)
		}
		return nil
	}

	zr, _, err := openPayload()
	if err != nil {
		return fmt.Errorf("installed repair payload unavailable: %w", err)
	}
	_ = killRuntime()
	if err := extractPayload(zr, p.Base); err != nil {
		return fmt.Errorf("restore embedded payload: %w", err)
	}
	return nil
}

func machineInstall(catalogDir string) error {
	// Remove privileged scheduled tasks created by older RC builds. Their action
	// pointed to a user-writable LocalAppData executable, which is not appropriate
	// for a widely distributed release.
	removeLegacyMachineRepairTasks()
	return ensureSMBShare(catalogDir)
}

func machineRepair(catalogDir string) error {
	return ensureSMBShare(catalogDir)
}

func machineUninstall() error {
	// SMB share removal requires elevation. Fail the uninstall if this machine-level
	// cleanup cannot be completed; leaving a stale catalog is worse than aborting.
	script := `$ErrorActionPreference='Stop'; ` +
		`$s=Get-SmbShare -Name '` + psEscape(catalogShareName) + `' -ErrorAction SilentlyContinue; ` +
		`if($s){Remove-SmbShare -Name '` + psEscape(catalogShareName) + `' -Force -Confirm:$false -ErrorAction Stop}`
	if err := runPowerShell(script); err != nil {
		return fmt.Errorf("remove local catalog share: %w", err)
	}

	// Cleanup tasks from older release candidates. A missing task is already the
	// desired state.
	removeLegacyMachineRepairTasks()
	return nil
}

func ensureSMBShare(catalogDir string) error {
	if !dirExists(catalogDir) {
		return fmt.Errorf("catalog directory does not exist: %s", catalogDir)
	}
	script := `$ErrorActionPreference='Stop'; ` +
		`$svc=Get-Service -Name 'LanmanServer' -ErrorAction Stop; ` +
		`if($svc.StartType -eq 'Disabled'){Set-Service -Name 'LanmanServer' -StartupType Automatic}; ` +
		`if($svc.Status -ne 'Running'){Start-Service -Name 'LanmanServer'}; ` +
		`$everyone=([System.Security.Principal.SecurityIdentifier]'S-1-1-0').Translate([System.Security.Principal.NTAccount]).Value; ` +
		`$name='` + psEscape(catalogShareName) + `'; $path='` + psEscape(catalogDir) + `'; ` +
		`$s=Get-SmbShare -Name $name -ErrorAction SilentlyContinue; ` +
		`if($s -and ($s.Path.TrimEnd('\') -ne $path.TrimEnd('\'))){Remove-SmbShare -Name $name -Force -Confirm:$false; $s=$null}; ` +
		`if(-not $s){New-SmbShare -Name $name -Path $path -ReadAccess $everyone -FolderEnumerationMode AccessBased | Out-Null} ` +
		`else {Grant-SmbShareAccess -Name $name -AccountName $everyone -AccessRight Read -Force -ErrorAction SilentlyContinue | Out-Null}`
	return runPowerShell(script)
}

func removeLegacyMachineRepairTasks() {
	_ = runHiddenAndWait("schtasks.exe", "/Delete", "/TN", taskStartup, "/F")
	_ = runHiddenAndWait("schtasks.exe", "/Delete", "/TN", taskPeriodic, "/F")
}

func runElevatedSelf(installedSetup, mode, arg string) error {
	argLine := mode
	if arg != "" {
		argLine += ` "` + strings.ReplaceAll(arg, `"`, `\"`) + `"`
	}
	script := `$ErrorActionPreference='Stop'; $p=Start-Process -FilePath '` + psEscape(installedSetup) + `' -ArgumentList '` + psEscape(argLine) + `' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`
	return runPowerShell(script)
}

func startRuntimeIfNeeded(p appPaths) error {
	if _, ok := readHealth(600 * time.Millisecond); ok {
		return nil
	}
	cmd := exec.Command(p.Launcher, "--serve", "--data-dir", p.Data, "--web-dir", p.Web, "--port", strconv.Itoa(runtimePort))
	hideWindow(cmd)
	return cmd.Run()
}

func killRuntime() error {
	cmd := exec.Command("taskkill.exe", "/IM", "milabbr-runtime.exe", "/F")
	hideWindow(cmd)
	_ = cmd.Run()
	return nil
}

func catalogReachable(p appPaths) bool {
	unc := `\\` + computerName() + `\` + catalogShareName + `\MilAbbrTools.xml`
	return fileExists(unc)
}

func officeRegistryVersions() []string {
	versions := map[string]bool{"16.0": true}
	for _, root := range []string{
		`HKCU\Software\Microsoft\Office`,
		`HKLM\Software\Microsoft\Office`,
		`HKLM\Software\WOW6432Node\Microsoft\Office`,
	} {
		cmd := exec.Command("reg.exe", "QUERY", root)
		hideWindow(cmd)
		out, err := cmd.CombinedOutput()
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(out), "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			parts := strings.Split(line, `\`)
			candidate := parts[len(parts)-1]
			f, err := strconv.ParseFloat(candidate, 64)
			if err == nil && f >= 16.0 {
				versions[candidate] = true
			}
		}
	}
	out := make([]string, 0, len(versions))
	for v := range versions {
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool {
		a, _ := strconv.ParseFloat(out[i], 64)
		b, _ := strconv.ParseFloat(out[j], 64)
		return a < b
	})
	return out
}

func computerName() string {
	if v := strings.TrimSpace(os.Getenv("COMPUTERNAME")); v != "" {
		return v
	}
	if h, err := os.Hostname(); err == nil && h != "" {
		return h
	}
	return "localhost"
}

func webView2Installed() bool {
	return webView2Version() != ""
}

func webView2Version() string {
	keys := []string{
		`HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\` + webView2AppID,
		`HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\` + webView2AppID,
		`HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\` + webView2AppID,
	}
	for _, key := range keys {
		if v := strings.TrimSpace(queryRegValue(key, "pv")); v != "" && v != "0.0.0.0" {
			return v
		}
	}
	return ""
}

func verifyMicrosoftSignedExecutable(path string) error {
	verify := `$s=Get-AuthenticodeSignature -LiteralPath '` + psEscape(path) + `'; if($s.Status -ne 'Valid'){exit 9}; if(-not $s.SignerCertificate -or $s.SignerCertificate.Subject -notmatch 'Microsoft'){exit 10}`
	if err := runPowerShell(verify); err != nil {
		return fmt.Errorf("Microsoft signature validation failed: %w", err)
	}
	return nil
}

func localWebView2Installer() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	dir := filepath.Dir(exe)

	archName := ""
	switch runtime.GOARCH {
	case "arm64":
		archName = "MicrosoftEdgeWebView2RuntimeInstallerARM64.exe"
	default:
		archName = "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
	}

	candidates := []string{
		filepath.Join(dir, archName),
		filepath.Join(dir, "MicrosoftEdgeWebView2RuntimeInstaller.exe"),
		filepath.Join(dir, "redist", archName),
		filepath.Join(dir, "redist", "MicrosoftEdgeWebView2RuntimeInstaller.exe"),
	}
	for _, candidate := range candidates {
		if fileExists(candidate) {
			return candidate
		}
	}
	return ""
}

func waitForWebView2Install() error {
	deadline := time.Now().Add(120 * time.Second)
	for time.Now().Before(deadline) {
		if webView2Installed() {
			return nil
		}
		time.Sleep(1500 * time.Millisecond)
	}
	return errors.New("WebView2 Runtime was not detected after installation")
}

func installWebView2() error {
	// Local distribution path: if an official Microsoft Evergreen Standalone
	// installer is placed beside MilAbbrTools-Setup.exe (or in .\redist), use
	// it first. This allows fully offline installation on machines that don't
	// already have WebView2.
	if local := localWebView2Installer(); local != "" {
		if err := verifyMicrosoftSignedExecutable(local); err != nil {
			return fmt.Errorf("local WebView2 installer is not trusted: %w", err)
		}
		if err := runHiddenAndWait(local, "/silent", "/install"); err != nil {
			return fmt.Errorf("local WebView2 installer failed: %w", err)
		}
		return waitForWebView2Install()
	}

	// Normal first-install path: download Microsoft's signed Evergreen
	// bootstrapper when Internet is available.
	tmp := filepath.Join(os.TempDir(), "MicrosoftEdgeWebview2Setup.exe")
	_ = os.Remove(tmp)

	client := &http.Client{Timeout: 90 * time.Second}
	resp, err := client.Get(webView2Bootstrap)
	if err != nil {
		return fmt.Errorf("WebView2 is missing and no local offline installer was found; download bootstrapper: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("download bootstrapper: HTTP %s", resp.Status)
	}
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(out, io.LimitReader(resp.Body, 20*1024*1024))
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}

	if err := verifyMicrosoftSignedExecutable(tmp); err != nil {
		return fmt.Errorf("WebView2 bootstrapper signature validation failed: %w", err)
	}

	if err := runHiddenAndWait(tmp, "/silent", "/install"); err != nil {
		return fmt.Errorf("WebView2 bootstrapper failed: %w", err)
	}

	if err := waitForWebView2Install(); err != nil {
		return err
	}
	_ = os.Remove(tmp)
	return nil
}

func readHealth(timeout time.Duration) (healthPayload, bool) {
	transport := &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}} // localhost setup/repair probe only
	client := &http.Client{Transport: transport, Timeout: 1200 * time.Millisecond}
	deadline := time.Now().Add(timeout)
	url := fmt.Sprintf("https://localhost:%d/health", runtimePort)
	for time.Now().Before(deadline) {
		resp, err := client.Get(url)
		if err == nil {
			var h healthPayload
			err = json.NewDecoder(io.LimitReader(resp.Body, 64*1024)).Decode(&h)
			resp.Body.Close()
			if err == nil && resp.StatusCode >= 200 && resp.StatusCode < 300 && h.Status == "ok" {
				return h, true
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	return healthPayload{}, false
}

func showStatus() {
	p, err := paths()
	if err != nil {
		message("Mil Abbr Tools Status", err.Error(), MB_OK|MB_ICONERROR)
		return
	}
	h, healthy := readHealth(1200 * time.Millisecond)
	catalogURL := `\\` + computerName() + `\` + catalogShareName
	officeVersions := officeRegistryVersions()
	trusted := false
	for _, ver := range officeVersions {
		key := fmt.Sprintf(`HKCU\Software\Microsoft\Office\%s\WEF\TrustedCatalogs\%s`, ver, catalogID)
		if strings.EqualFold(queryRegValue(key, "Url"), catalogURL) && queryRegValue(key, "Flags") != "" {
			trusted = true
			break
		}
	}
	startupRuntime := queryRegValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRuntime) != ""
	startupRepair := queryRegValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRepair) != ""
	legacyStartup := queryRegValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, legacyRunValue) != ""

	lines := []string{
		"Mil Abbr Tools — Windows Status",
		"",
		"Runtime file: " + yesNo(fileExists(p.Runtime)),
		"Background launcher: " + yesNo(fileExists(p.Launcher)),
		"Runtime health: " + yesNo(healthy),
		"Web app: " + yesNo(fileExists(filepath.Join(p.Web, "index.html"))),
		"Office manifest: " + yesNo(fileExists(p.Manifest)),
		"Trusted Shared Catalog: " + yesNo(trusted),
		"Catalog share reachable: " + yesNo(catalogReachable(p)),
		"Windows runtime startup: " + yesNo(startupRuntime),
		"Windows self-repair startup: " + yesNo(startupRepair),
		"Legacy startup entry removed: " + yesNo(!legacyStartup),
		"WebView2 Runtime: " + yesNo(webView2Installed()),
		"WebView2 version: " + valueOr(webView2Version(), "not detected"),
		"Office registry versions: " + strings.Join(officeVersions, ", "),
		"",
		"Catalog URL:",
		catalogURL,
		"",
		"Add-in ID:",
		addinID,
	}
	if healthy {
		lines = append(lines, "", "Runtime version: "+h.Version, fmt.Sprintf("CA trusted: %v", h.CATrusted), fmt.Sprintf("CA days remaining: %d", h.CADaysRemaining), fmt.Sprintf("TLS days remaining: %d", h.TLSDaysRemaining))
	}
	lines = append(lines, "", "Repair log:", p.RepairLog)
	message("Mil Abbr Tools Status", strings.Join(lines, "\n"), MB_OK|MB_ICONINFORMATION)
}

func uninstall(interactive bool) error {
	if isOfficeRunning() {
		return errors.New("please completely quit Microsoft Word and PowerPoint before uninstalling Mil Abbr Tools")
	}
	if interactive && message("Uninstall Mil Abbr Tools", "Remove Mil Abbr Tools from this Windows user?\n\nThis removes the local runtime, trusted catalog, certificate, startup/self-repair entries, logs, and installed application files.", MB_YESNO|MB_ICONWARNING) != IDYES {
		return nil
	}

	p, err := paths()
	if err != nil {
		return err
	}

	_ = killRuntime()

	// Remove the elevated machine-level pieces FIRST. If the user declines UAC,
	// abort before deleting per-user registrations so the current installation
	// remains repairable instead of ending in a half-uninstalled state.
	machineExe := p.InstalledSetup
	if !fileExists(machineExe) {
		if self, e := os.Executable(); e == nil {
			machineExe = self
		}
	}
	if err := runElevatedSelf(machineExe, "--machine-uninstall", ""); err != nil {
		return fmt.Errorf("remove machine-level catalog/self-repair components: %w", err)
	}

	_ = regDeleteValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRuntime)
	_ = regDeleteValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, runValueRepair)
	_ = regDeleteValue(`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, legacyRunValue)

	for _, ver := range officeRegistryVersions() {
		_ = regDeleteKey(fmt.Sprintf(`HKCU\Software\Microsoft\Office\%s\WEF\TrustedCatalogs\%s`, ver, catalogID))
		devKey := fmt.Sprintf(`HKCU\Software\Microsoft\Office\%s\WEF\Developer`, ver)
		_ = regDeleteValue(devKey, addinID)
		_ = regDeleteKey(devKey + `\` + addinID)
	}

	_ = regDeleteKey(`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MilAbbrTools`)
	_ = removeMilAbbrCertificate()
	_ = removeStartMenuShortcuts()

	if interactive {
		message("Mil Abbr Tools", "Uninstall complete.\n\nMil Abbr Tools has been removed. Office may keep a cached ribbon entry until Word/PowerPoint is reopened. No unrelated Office add-ins are removed.", MB_OK|MB_ICONINFORMATION)
	}

	// The uninstaller executable lives inside p.Base, so Windows keeps it locked
	// until this process exits. Use a tiny helper in %TEMP% that waits for this PID,
	// then retries removal of the entire application directory.
	if err := scheduleInstallFolderRemoval(p.Base, os.Getpid()); err != nil {
		return fmt.Errorf("schedule final install-folder cleanup: %w", err)
	}
	return nil
}

func writeUninstallInfo(installedSetup, installDir, version string) error {
	key := `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MilAbbrTools`
	vals := [][2]string{
		{"DisplayName", productName},
		{"DisplayVersion", version},
		{"Publisher", "Sainik Md. Mosharof Hossain"},
		{"InstallLocation", installDir},
		{"InstallDate", time.Now().Format("20060102")},
		{"DisplayIcon", installedSetup},
		{"UninstallString", quoteCmd(installedSetup) + " --uninstall"},
		{"QuietUninstallString", quoteCmd(installedSetup) + " --quiet-uninstall"},
		{"RepairPath", quoteCmd(installedSetup) + " --repair"},
		{"Comments", "Offline-first abbreviation tools for Microsoft Word and PowerPoint"},
	}
	for _, v := range vals {
		if err := regAddString(key, v[0], v[1]); err != nil {
			return err
		}
	}
	_ = regAddDWORD(key, "NoModify", 1)
	_ = regAddDWORD(key, "NoRepair", 0)
	if kb := directorySizeKB(installDir); kb > 0 {
		_ = regAddDWORD(key, "EstimatedSize", kb)
	}
	return nil
}

func createStartMenuShortcuts(installedSetup string) error {
	appData := os.Getenv("APPDATA")
	if appData == "" {
		return errors.New("APPDATA is not set")
	}
	dir := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Mil Abbr Tools")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	if err := makeShortcut(filepath.Join(dir, "Check Mil Abbr Tools.lnk"), installedSetup, "--status", "Check Mil Abbr Tools health and compatibility"); err != nil {
		return err
	}
	if err := makeShortcut(filepath.Join(dir, "Repair Mil Abbr Tools.lnk"), installedSetup, "--repair", "Repair Mil Abbr Tools local components"); err != nil {
		return err
	}
	return makeShortcut(filepath.Join(dir, "Uninstall Mil Abbr Tools.lnk"), installedSetup, "--uninstall", "Uninstall Mil Abbr Tools")
}

func removeStartMenuShortcuts() error {
	appData := os.Getenv("APPDATA")
	if appData == "" {
		return nil
	}
	return os.RemoveAll(filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Mil Abbr Tools"))
}

func scheduleInstallFolderRemoval(base string, pid int) error {
	tmp := filepath.Join(os.TempDir(), fmt.Sprintf("milabbr-uninstall-cleanup-%d.ps1", pid))
	basePS := psEscape(base)
	tmpPS := psEscape(tmp)
	script := fmt.Sprintf(`$ErrorActionPreference='SilentlyContinue'
$pidToWait=%d
for($i=0;$i -lt 120;$i++){
  if(-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)){break}
  Start-Sleep -Milliseconds 250
}
for($i=0;$i -lt 40;$i++){
  Remove-Item -LiteralPath '%s' -Recurse -Force -ErrorAction SilentlyContinue
  if(-not (Test-Path -LiteralPath '%s')){break}
  Start-Sleep -Milliseconds 500
}
Remove-Item -LiteralPath '%s' -Force -ErrorAction SilentlyContinue
`, pid, basePS, basePS, tmpPS)
	if err := os.WriteFile(tmp, []byte(script), 0600); err != nil {
		return err
	}
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", tmp)
	hideWindow(cmd)
	if err := cmd.Start(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func directorySizeKB(root string) int {
	var total int64
	_ = filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err == nil && info != nil && !info.IsDir() {
			total += info.Size()
		}
		return nil
	})
	if total <= 0 {
		return 0
	}
	kb := (total + 1023) / 1024
	maxInt := int64(^uint(0) >> 1)
	if kb > maxInt {
		return int(maxInt)
	}
	return int(kb)
}

func makeShortcut(linkPath, target, args, description string) error {
	script := fmt.Sprintf(`$ws=New-Object -ComObject WScript.Shell; $s=$ws.CreateShortcut('%s'); $s.TargetPath='%s'; $s.Arguments='%s'; $s.Description='%s'; $s.Save()`, psEscape(linkPath), psEscape(target), psEscape(args), psEscape(description))
	return runPowerShell(script)
}

func removeMilAbbrCertificate() error {
	script := `$ErrorActionPreference='SilentlyContinue'; ` +
		`foreach($store in @('Cert:\CurrentUser\Root','Cert:\CurrentUser\My')){` +
		`Get-ChildItem $store | Where-Object { $_.Subject -like '*CN=Mil Abbr Tools Local CA*' -or ($_.Subject -like '*CN=localhost*' -and $_.Issuer -like '*Mil Abbr Tools Local CA*') } | Remove-Item -Force -ErrorAction SilentlyContinue}`
	return runPowerShell(script)
}

func isOfficeRunning() bool {
	for _, proc := range []string{"WINWORD.EXE", "POWERPNT.EXE"} {
		out, _ := exec.Command("tasklist.exe", "/FI", "IMAGENAME eq "+proc, "/NH").CombinedOutput()
		if bytes.Contains(bytes.ToUpper(out), []byte(proc)) {
			return true
		}
	}
	return false
}

func findPayloadFooter(f *os.File, fileSize int64) (int64, int64, error) {
	if fileSize < footerSize {
		return 0, 0, errors.New("installer payload footer is missing")
	}

	start := fileSize - footerSearchWindow
	if start < 0 {
		start = 0
	}
	length := fileSize - start
	buf := make([]byte, int(length))
	if _, err := f.ReadAt(buf, start); err != nil && err != io.EOF {
		return 0, 0, fmt.Errorf("read installer footer area: %w", err)
	}

	magic := []byte(footerMagic)
	for i := len(buf) - footerSize; i >= 0; i-- {
		if !bytes.Equal(buf[i:i+16], magic) {
			continue
		}
		offset := int64(binary.LittleEndian.Uint64(buf[i+16 : i+24]))
		size := int64(binary.LittleEndian.Uint64(buf[i+24 : i+32]))
		footerPos := start + int64(i)

		if offset <= 0 || size <= 0 {
			continue
		}
		// Strong validation: the embedded ZIP must finish immediately before
		// this exact footer. Any Authenticode bytes may follow the footer.
		if offset+size != footerPos {
			continue
		}
		if footerPos+footerSize > fileSize {
			continue
		}
		return offset, size, nil
	}

	return 0, 0, errors.New("Mil Abbr installer payload footer was not found")
}

func openPayload() (*zip.Reader, string, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, "", err
	}
	f, err := os.Open(exe)
	if err != nil {
		return nil, "", err
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, "", err
	}
	if st.Size() < footerSize {
		f.Close()
		return nil, "", errors.New("installer payload footer is missing")
	}

	// The unsigned installer stores the payload footer at EOF. Authenticode
	// signing appends the PE certificate table after our overlay, so a signed
	// installer no longer has the Mil Abbr footer in the final 32 bytes.
	// Search backwards near EOF and accept only a marker whose encoded
	// payload ends exactly where the footer begins.
	offset, size, err := findPayloadFooter(f, st.Size())
	if err != nil {
		f.Close()
		return nil, "", err
	}
	section := io.NewSectionReader(f, offset, size)
	zr, err := zip.NewReader(section, size)
	if err != nil {
		f.Close()
		return nil, "", fmt.Errorf("open embedded payload: %w", err)
	}
	version := "1.0.0"
	for _, zf := range zr.File {
		if filepath.ToSlash(zf.Name) == "version.txt" {
			rc, e := zf.Open()
			if e == nil {
				b, _ := io.ReadAll(io.LimitReader(rc, 128))
				rc.Close()
				if s := strings.TrimSpace(string(b)); s != "" {
					version = s
				}
			}
			break
		}
	}
	return zr, version, nil
}

func extractPayload(zr *zip.Reader, base string) error {
	for _, zf := range zr.File {
		name := filepath.Clean(filepath.FromSlash(zf.Name))
		if name == "." || strings.HasPrefix(name, ".."+string(os.PathSeparator)) || filepath.IsAbs(name) {
			return fmt.Errorf("unsafe payload path: %s", zf.Name)
		}
		if name == "version.txt" {
			continue
		}
		target := filepath.Join(base, name)
		baseClean := filepath.Clean(base) + string(os.PathSeparator)
		targetClean := filepath.Clean(target)
		if targetClean != filepath.Clean(base) && !strings.HasPrefix(targetClean, baseClean) {
			return fmt.Errorf("payload escapes install folder: %s", zf.Name)
		}
		if zf.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return err
		}
		rc, err := zf.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0644)
		if err != nil {
			rc.Close()
			return err
		}
		_, copyErr := io.Copy(out, rc)
		closeErr := out.Close()
		rc.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}

func runPowerShell(script string) error {
	encoded := encodePowerShell(script)
	return runHiddenAndWait("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded)
}

func encodePowerShell(s string) string {
	u16 := utf16.Encode([]rune(s))
	b := make([]byte, len(u16)*2)
	for i, v := range u16 {
		b[i*2] = byte(v)
		b[i*2+1] = byte(v >> 8)
	}
	return base64.StdEncoding.EncodeToString(b)
}

func regAddString(key, name, value string) error {
	return runHiddenAndWait("reg.exe", "ADD", key, "/v", name, "/t", "REG_SZ", "/d", value, "/f")
}

func regAddDWORD(key, name string, value int) error {
	return runHiddenAndWait("reg.exe", "ADD", key, "/v", name, "/t", "REG_DWORD", "/d", strconv.Itoa(value), "/f")
}

func regDeleteValue(key, name string) error {
	cmd := exec.Command("reg.exe", "DELETE", key, "/v", name, "/f")
	hideWindow(cmd)
	_ = cmd.Run()
	return nil
}

func regDeleteKey(key string) error {
	cmd := exec.Command("reg.exe", "DELETE", key, "/f")
	hideWindow(cmd)
	_ = cmd.Run()
	return nil
}

func queryRegValue(key, name string) string {
	cmd := exec.Command("reg.exe", "QUERY", key, "/v", name)
	hideWindow(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(out), "\n") {
		if strings.Contains(strings.ToLower(line), strings.ToLower(name)) && strings.Contains(line, "REG_") {
			fields := strings.Fields(line)
			if len(fields) >= 3 {
				return strings.Join(fields[2:], " ")
			}
		}
	}
	return ""
}

func runHiddenAndWait(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	hideWindow(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil {
		text := strings.TrimSpace(string(out))
		if text != "" {
			return fmt.Errorf("%s: %s", err, text)
		}
		return err
	}
	return nil
}

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func message(title, text string, flags uintptr) int {
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(text)
	ret, _, _ := procMessageBoxW.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), flags)
	return int(ret)
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		return err
	}
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	closeErr := out.Close()
	if err != nil {
		return err
	}
	return closeErr
}

func filesEqual(a, b string) (bool, error) {
	aa, err := os.ReadFile(a)
	if err != nil {
		return false, err
	}
	bb, err := os.ReadFile(b)
	if err != nil {
		return false, err
	}
	return bytes.Equal(aa, bb), nil
}

func fileExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func dirExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.IsDir()
}

func samePath(a, b string) bool {
	aa, _ := filepath.Abs(a)
	bb, _ := filepath.Abs(b)
	return strings.EqualFold(filepath.Clean(aa), filepath.Clean(bb))
}

func yesNo(v bool) string {
	if v {
		return "OK"
	}
	return "MISSING"
}

func valueOr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}

func quoteCmd(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
}

func psEscape(s string) string {
	return strings.ReplaceAll(s, "'", "''")
}

func appendRepairLog(path, text string) {
	_ = os.MkdirAll(filepath.Dir(path), 0755)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err != nil {
		return
	}
	defer f.Close()
	_, _ = fmt.Fprintf(f, "%s %s\n", time.Now().Format(time.RFC3339), text)
}
