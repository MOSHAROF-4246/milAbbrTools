package main

import (
	"bufio"
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
)

const (
	productName    = "Mil Abbr Tools Local Runtime"
	runtimeVersion = "26.4.0"
	defaultPort    = 34781
)

type config struct {
	dataDir  string
	webDir   string
	port     int
	initCert bool
	serve    bool
	version  bool
}

type healthPayload struct {
	Product          string `json:"product"`
	Version          string `json:"version"`
	Status           string `json:"status"`
	TLSDaysRemaining int    `json:"tlsDaysRemaining"`
	CADaysRemaining  int    `json:"caDaysRemaining"`
	CATrusted        bool   `json:"caTrusted"`
}

type pptBridge struct {
	mu     sync.Mutex
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stdout *bufio.Reader
}

type pptBridgeResponse struct {
	OK         bool   `json:"ok"`
	Mode       string `json:"mode,omitempty"`
	Text       string `json:"text,omitempty"`
	ShapeCount int    `json:"shapeCount,omitempty"`
	Error      string `json:"error,omitempty"`
	Count      int    `json:"count,omitempty"`
}

func encodePowerShellCommand(script string) string {
	runes := utf16.Encode([]rune(script))
	raw := make([]byte, len(runes)*2)
	for i, r := range runes {
		binary.LittleEndian.PutUint16(raw[i*2:], r)
	}
	return base64.StdEncoding.EncodeToString(raw)
}

func (b *pptBridge) closeLocked() {
	if b.stdin != nil {
		_ = b.stdin.Close()
	}
	if b.cmd != nil && b.cmd.Process != nil {
		_ = b.cmd.Process.Kill()
	}
	b.cmd = nil
	b.stdin = nil
	b.stdout = nil
}

func (b *pptBridge) ensureStartedLocked() error {
	if runtime.GOOS != "windows" {
		return errors.New("PowerPoint native bridge is available only on Windows")
	}

	if b.cmd != nil && b.cmd.Process != nil && b.cmd.ProcessState == nil && b.stdin != nil && b.stdout != nil {
		return nil
	}

	b.closeLocked()

	cmd := exec.Command(
		"powershell.exe",
		"-NoLogo",
		"-NoProfile",
		"-NonInteractive",
		"-ExecutionPolicy", "Bypass",
		"-EncodedCommand", encodePowerShellCommand(powerPointBridgeScript),
	)

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return err
	}

	cmd.Stderr = os.Stderr

	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		return err
	}

	b.cmd = cmd
	b.stdin = stdin
	b.stdout = bufio.NewReader(stdoutPipe)
	return nil
}

func (b *pptBridge) request(payload any) ([]byte, error) {
	b.mu.Lock()
	defer b.mu.Unlock()

	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	for attempt := 0; attempt < 2; attempt++ {
		if err := b.ensureStartedLocked(); err != nil {
			return nil, err
		}

		if _, err := b.stdin.Write(append(raw, '\n')); err != nil {
			b.closeLocked()
			continue
		}

		line, err := b.stdout.ReadBytes('\n')
		if err != nil {
			b.closeLocked()
			continue
		}

		line = []byte(strings.TrimSpace(string(line)))
		if len(line) == 0 {
			b.closeLocked()
			continue
		}

		return line, nil
	}

	return nil, errors.New("PowerPoint native bridge did not respond")
}

const powerPointBridgeScript = `
$ErrorActionPreference = 'Stop'

function Write-BridgeResponse($value) {
  $json = $value | ConvertTo-Json -Compress -Depth 8
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

function Get-PowerPointApplication {
  return [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
}

function Test-WordChar([char]$ch) {
  return ([string]$ch) -match "[\p{L}\p{N}'’/_-]"
}

function Resolve-TextShape($selection, $textRange) {
  try {
    $shapeRange = $selection.ShapeRange
    if ($null -ne $shapeRange -and $shapeRange.Count -ge 1) {
      return $shapeRange.Item(1)
    }
  } catch {}

  try {
    $parent = $textRange.Parent
    if ($null -ne $parent) {
      try {
        $null = $parent.HasTextFrame
        return $parent
      } catch {}

      try {
        $shape = $parent.Parent
        $null = $shape.HasTextFrame
        return $shape
      } catch {}
    }
  } catch {}

  return $null
}

function Get-CursorWordInfo($selection, $textRange) {
  $shape = Resolve-TextShape $selection $textRange
  if ($null -eq $shape) {
    return $null
  }

  try {
    if ([int]$shape.HasTextFrame -eq 0 -or [int]$shape.TextFrame.HasText -eq 0) {
      return $null
    }
  } catch {
    return $null
  }

  $fullText = [string]$shape.TextFrame.TextRange.Text
  if ([string]::IsNullOrEmpty($fullText)) {
    return $null
  }

  $caret = [int]$textRange.Start - 1
  if ($caret -lt 0) { $caret = 0 }
  if ($caret -gt $fullText.Length) { $caret = $fullText.Length }

  $probe = $caret

  if ($probe -ge $fullText.Length -or -not (Test-WordChar $fullText[$probe])) {
    if ($probe -gt 0 -and (Test-WordChar $fullText[$probe - 1])) {
      $probe = $probe - 1
    }
  }

  if ($probe -lt 0 -or $probe -ge $fullText.Length -or -not (Test-WordChar $fullText[$probe])) {
    return $null
  }

  $left = $probe
  while ($left -gt 0 -and (Test-WordChar $fullText[$left - 1])) {
    $left--
  }

  $right = $probe + 1
  while ($right -lt $fullText.Length -and (Test-WordChar $fullText[$right])) {
    $right++
  }

  $wordLength = $right - $left
  if ($wordLength -le 0) {
    return $null
  }

  return @{
    Shape = $shape
    Text = $fullText.Substring($left, $wordLength)
    Start = $left
    Length = $wordLength
  }
}

function Get-TextShapesFromSelection($selection) {
  $items = @()
  try {
    $shapeRange = $selection.ShapeRange
    for ($i = 1; $i -le $shapeRange.Count; $i++) {
      $shape = $shapeRange.Item($i)
      try {
        if ([int]$shape.HasTextFrame -ne 0 -and [int]$shape.TextFrame.HasText -ne 0) {
          $items += [pscustomobject]@{
            Shape = $shape
            Text = [string]$shape.TextFrame.TextRange.Text
          }
        }
      } catch {}
    }
  } catch {}

  return @($items)
}

function Get-SelectionSnapshot {
  $app = Get-PowerPointApplication
  $selection = $app.ActiveWindow.Selection
  $selectionType = [int]$selection.Type

  if ($selectionType -eq 3) {
    $textRange = $selection.TextRange
    $text = [string]$textRange.Text

    if (-not [string]::IsNullOrEmpty($text)) {
      return @{
        ok = $true
        mode = 'highlight'
        text = $text
        shapeCount = 1
      }
    }

    $word = Get-CursorWordInfo $selection $textRange
    if ($null -ne $word) {
      return @{
        ok = $true
        mode = 'cursorWord'
        text = [string]$word.Text
        shapeCount = 1
      }
    }

    return @{
      ok = $true
      mode = 'none'
      text = ''
      shapeCount = 0
    }
  }

  if ($selectionType -eq 2) {
    $items = @(Get-TextShapesFromSelection $selection)
    if ($items.Count -eq 0) {
      return @{
        ok = $true
        mode = 'none'
        text = ''
        shapeCount = 0
      }
    }

    $texts = @()
    foreach ($item in $items) {
      $texts += [string]$item.Text
    }

    return @{
      ok = $true
      mode = 'shape'
      text = [string]::Join(([Environment]::NewLine + [Environment]::NewLine), $texts)
      shapeCount = $items.Count
    }
  }

  return @{
    ok = $true
    mode = 'none'
    text = ''
    shapeCount = 0
  }
}

function Apply-ReplacementsToRange($baseRange, $expectedText, $replacements) {
  $current = [string]$baseRange.Text
  if ($current -ne [string]$expectedText) {
    throw "PowerPoint text changed before conversion. Reselect and try again."
  }

  $ordered = @($replacements) | Sort-Object @{Expression={[int]$_.start};Descending=$true}
  $count = 0

  foreach ($rep in $ordered) {
    $start = [int]$rep.start
    $end = [int]$rep.end
    $length = $end - $start

    if ($start -lt 0 -or $length -le 0 -or $end -gt $current.Length) {
      throw "Invalid replacement range."
    }

    $targetRange = $baseRange.Characters($start + 1, $length)
    $actual = [string]$targetRange.Text
    $expectedMatch = [string]$rep.matchedText

    if ($expectedMatch -and $actual -ne $expectedMatch) {
      throw "PowerPoint text changed before conversion. Reselect and try again."
    }

    $targetRange.Text = [string]$rep.target
    $count++
  }

  return $count
}

function Replace-NativeSelection($request) {
  $app = Get-PowerPointApplication
  $selection = $app.ActiveWindow.Selection
  $mode = [string]$request.mode
  $expectedText = [string]$request.expectedText
  $replacements = @($request.replacements)

  if ($mode -eq 'highlight') {
    if ([int]$selection.Type -ne 3) {
      throw "The PowerPoint text selection changed."
    }

    $range = $selection.TextRange
    return Apply-ReplacementsToRange $range $expectedText $replacements
  }

  if ($mode -eq 'cursorWord') {
    if ([int]$selection.Type -ne 3) {
      throw "The PowerPoint cursor point changed."
    }

    $textRange = $selection.TextRange
    $word = Get-CursorWordInfo $selection $textRange
    if ($null -eq $word -or [string]$word.Text -ne $expectedText) {
      throw "The word at the PowerPoint cursor point changed."
    }

    $baseRange = $word.Shape.TextFrame.TextRange.Characters([int]$word.Start + 1, [int]$word.Length)
    return Apply-ReplacementsToRange $baseRange $expectedText $replacements
  }

  if ($mode -eq 'shape') {
    if ([int]$selection.Type -ne 2) {
      throw "The PowerPoint shape selection changed."
    }

    $items = @(Get-TextShapesFromSelection $selection)
    if ($items.Count -eq 0) {
      throw "No selected PowerPoint text shape was found."
    }

    $texts = @()
    foreach ($item in $items) {
      $texts += [string]$item.Text
    }

    # IMPORTANT: JavaScript receives the exact CRLF characters emitted here.
    # On Windows Environment.NewLine is two characters (\r\n), so two
    # newlines between shapes occupy FOUR JavaScript string positions. The
    # previous bridge hard-coded +2 while building the segment map, which made
    # every shape after the first start two characters too early and produced
    # the false "crossed PowerPoint shape boundaries" error.
    $separator = [Environment]::NewLine + [Environment]::NewLine
    $separatorLength = $separator.Length

    $joined = [string]::Join($separator, $texts)
    if ($joined -ne $expectedText) {
      throw "The selected PowerPoint shape text changed."
    }

    $segments = @()
    $offset = 0
    for ($i = 0; $i -lt $items.Count; $i++) {
      $text = [string]$items[$i].Text
      $segments += [pscustomobject]@{
        Item = $items[$i]
        Start = $offset
        End = $offset + $text.Length
      }
      $offset += $text.Length
      if ($i -lt ($items.Count - 1)) {
        $offset += $separatorLength
      }
    }

    $ordered = @($replacements) | Sort-Object @{Expression={[int]$_.start};Descending=$true}
    $count = 0

    foreach ($rep in $ordered) {
      $globalStart = [int]$rep.start
      $globalEnd = [int]$rep.end
      $segment = $null

      foreach ($candidate in $segments) {
        if ($globalStart -ge [int]$candidate.Start -and $globalEnd -le [int]$candidate.End) {
          $segment = $candidate
          break
        }
      }

      if ($null -eq $segment) {
        throw "A replacement crossed PowerPoint shape boundaries."
      }

      $localStart = $globalStart - [int]$segment.Start
      $length = $globalEnd - $globalStart
      if ($length -le 0) {
        throw "Invalid replacement range."
      }

      $shape = $segment.Item.Shape
      $targetRange = $shape.TextFrame.TextRange.Characters($localStart + 1, $length)
      $actual = [string]$targetRange.Text
      $expectedMatch = [string]$rep.matchedText

      if ($expectedMatch -and $actual -ne $expectedMatch) {
        throw "PowerPoint shape text changed before conversion."
      }

      $targetRange.Text = [string]$rep.target
      $count++
    }

    return $count
  }

  throw "No compatible PowerPoint text selection is active."
}

while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ([string]::IsNullOrWhiteSpace($line)) {
    continue
  }

  try {
    $request = $line | ConvertFrom-Json

    if ([string]$request.action -eq 'read') {
      Write-BridgeResponse (Get-SelectionSnapshot)
      continue
    }

    if ([string]$request.action -eq 'replace') {
      $count = Replace-NativeSelection $request
      Write-BridgeResponse @{
        ok = $true
        count = [int]$count
      }
      continue
    }

    Write-BridgeResponse @{
      ok = $false
      error = 'Unknown PowerPoint bridge action.'
    }
  } catch {
    Write-BridgeResponse @{
      ok = $false
      error = $_.Exception.Message
    }
  }
}
`

func main() {
	cfg := parseFlags()

	if cfg.version {
		fmt.Printf("%s %s (%s/%s)\n", productName, runtimeVersion, runtime.GOOS, runtime.GOARCH)
		return
	}

	if cfg.dataDir == "" {
		cfg.dataDir = defaultDataDir()
	}
	if cfg.webDir == "" {
		cfg.webDir = defaultWebDir()
	}

	if err := os.MkdirAll(cfg.dataDir, 0o700); err != nil {
		fatalf("create data directory: %v", err)
	}

	certs, err := ensureCertificates(cfg.dataDir)
	if err != nil {
		fatalf("initialize local HTTPS certificate: %v", err)
	}

	// Keep the local CA trusted on the active platform. This is deliberately
	// self-healing: if Office trust state is lost, runtime startup repairs it when allowed.
	if err := ensurePlatformCATrust(certs.caCert); err != nil {
		if runtime.GOOS == "windows" {
			fatalf("trust local HTTPS certificate: %v", err)
		}
		log.Printf("certificate trust maintenance warning: %v", err)
	}

	if cfg.initCert && !cfg.serve {
		fmt.Printf("Mil Abbr local certificates are ready.\n")
		fmt.Printf("CA certificate: %s\n", certs.caCert)
		fmt.Printf("Server certificate: %s\n", certs.serverCert)
		return
	}

	if !cfg.serve {
		cfg.serve = true
	}

	if err := serve(cfg, certs); err != nil {
		fatalf("%v", err)
	}
}

func parseFlags() config {
	var cfg config

	flag.StringVar(&cfg.dataDir, "data-dir", "", "Runtime data directory")
	flag.StringVar(&cfg.webDir, "web-dir", "", "Directory containing the built Mil Abbr web app")
	flag.IntVar(&cfg.port, "port", defaultPort, "HTTPS localhost port")
	flag.BoolVar(&cfg.initCert, "init-cert", false, "Create/refresh local HTTPS certificate files and exit")
	flag.BoolVar(&cfg.serve, "serve", false, "Run the local HTTPS server")
	flag.BoolVar(&cfg.version, "version", false, "Print runtime version")
	flag.Parse()

	if cfg.port < 1 || cfg.port > 65535 {
		fatalf("invalid port: %d", cfg.port)
	}

	return cfg
}

func defaultDataDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(".", "data")
	}

	switch runtime.GOOS {
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "MilAbbrTools", "data")
	case "windows":
		if local := os.Getenv("LOCALAPPDATA"); local != "" {
			return filepath.Join(local, "MilAbbrTools", "data")
		}
		return filepath.Join(home, "AppData", "Local", "MilAbbrTools", "data")
	default:
		return filepath.Join(home, ".local", "share", "MilAbbrTools", "data")
	}
}

func defaultWebDir() string {
	exe, err := os.Executable()
	if err != nil {
		return filepath.Join(".", "web")
	}
	return filepath.Join(filepath.Dir(exe), "web")
}

type certPaths struct {
	caCert     string
	caKey      string
	serverCert string
	serverKey  string
}

func ensureCertificates(dataDir string) (certPaths, error) {
	certDir := filepath.Join(dataDir, "certs")
	if err := os.MkdirAll(certDir, 0o700); err != nil {
		return certPaths{}, err
	}

	paths := certPaths{
		caCert:     filepath.Join(certDir, "milabbr-local-ca.crt"),
		caKey:      filepath.Join(certDir, "milabbr-local-ca.key"),
		serverCert: filepath.Join(certDir, "localhost.crt"),
		serverKey:  filepath.Join(certDir, "localhost.key"),
	}

	ca, caKey, err := loadOrCreateCA(paths)
	if err != nil {
		return certPaths{}, err
	}

	needsServer := true
	if certBytes, err := os.ReadFile(paths.serverCert); err == nil {
		if block, _ := pem.Decode(certBytes); block != nil {
			if cert, err := x509.ParseCertificate(block.Bytes); err == nil {
				// Renew well before expiry, confirm localhost SANs, and most importantly
				// ensure the leaf is signed by the CURRENT Mil Abbr CA. Without this
				// signature check, a rotated CA could leave an old leaf behind.
				if time.Until(cert.NotAfter) > 90*24*time.Hour &&
					time.Now().After(cert.NotBefore) &&
					cert.VerifyHostname("localhost") == nil &&
					cert.CheckSignatureFrom(ca) == nil {
					needsServer = false
				}
			}
		}
	}

	if !fileExists(paths.serverKey) {
		needsServer = true
	}

	if needsServer {
		if err := createServerCertificate(ca, caKey, paths); err != nil {
			return certPaths{}, err
		}
	}

	return paths, nil
}

func loadOrCreateCA(paths certPaths) (*x509.Certificate, *ecdsa.PrivateKey, error) {
	if fileExists(paths.caCert) && fileExists(paths.caKey) {
		certPEM, err := os.ReadFile(paths.caCert)
		if err != nil {
			return nil, nil, err
		}
		keyPEM, err := os.ReadFile(paths.caKey)
		if err != nil {
			return nil, nil, err
		}

		certBlock, _ := pem.Decode(certPEM)
		keyBlock, _ := pem.Decode(keyPEM)
		if certBlock != nil && keyBlock != nil {
			cert, certErr := x509.ParseCertificate(certBlock.Bytes)
			key, keyErr := x509.ParseECPrivateKey(keyBlock.Bytes)
			if certErr == nil && keyErr == nil && cert.IsCA && time.Until(cert.NotAfter) > 365*24*time.Hour {
				return cert, key, nil
			}
		}
	}

	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}

	serial, err := randomSerial()
	if err != nil {
		return nil, nil, err
	}

	now := time.Now()
	template := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   "Mil Abbr Tools Local CA",
			Organization: []string{"Mil Abbr Tools"},
		},
		NotBefore:             now.Add(-5 * time.Minute),
		NotAfter:              now.AddDate(10, 0, 0),
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage: x509.KeyUsageCertSign |
			x509.KeyUsageCRLSign |
			x509.KeyUsageDigitalSignature,
	}

	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		return nil, nil, err
	}

	if err := writeCert(paths.caCert, der, 0o644); err != nil {
		return nil, nil, err
	}
	if err := writeECKey(paths.caKey, key, 0o600); err != nil {
		return nil, nil, err
	}

	return template, key, nil
}

func createServerCertificate(ca *x509.Certificate, caKey *ecdsa.PrivateKey, paths certPaths) error {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}

	serial, err := randomSerial()
	if err != nil {
		return err
	}

	now := time.Now()
	template := &x509.Certificate{
		SerialNumber: serial,
		Subject: pkix.Name{
			CommonName:   "localhost",
			Organization: []string{"Mil Abbr Tools"},
		},
		NotBefore: now.Add(-5 * time.Minute),
		NotAfter:  now.Add(825 * 24 * time.Hour),
		DNSNames:  []string{"localhost"},
		IPAddresses: []net.IP{
			net.ParseIP("127.0.0.1"),
			net.ParseIP("::1"),
		},
		KeyUsage: x509.KeyUsageDigitalSignature |
			x509.KeyUsageKeyEncipherment,
		ExtKeyUsage: []x509.ExtKeyUsage{
			x509.ExtKeyUsageServerAuth,
		},
	}

	der, err := x509.CreateCertificate(rand.Reader, template, ca, &key.PublicKey, caKey)
	if err != nil {
		return err
	}

	if err := writeCert(paths.serverCert, der, 0o644); err != nil {
		return err
	}
	if err := writeECKey(paths.serverKey, key, 0o600); err != nil {
		return err
	}

	return nil
}

func parseCertificateFile(path string) (*x509.Certificate, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return nil, fmt.Errorf("no PEM certificate found in %s", path)
	}
	return x509.ParseCertificate(block.Bytes)
}

func certificateThumbprintSHA1(path string) (string, error) {
	cert, err := parseCertificateFile(path)
	if err != nil {
		return "", err
	}
	sum := sha1.Sum(cert.Raw)
	return strings.ToUpper(hex.EncodeToString(sum[:])), nil
}

func windowsCATrusted(caCertPath string) bool {
	if runtime.GOOS != "windows" {
		return false
	}
	thumb, err := certificateThumbprintSHA1(caCertPath)
	if err != nil {
		return false
	}
	cmd := exec.Command("certutil.exe", "-user", "-store", "Root", thumb)
	return cmd.Run() == nil
}

func darwinCATrusted(caCertPath string) bool {
	if runtime.GOOS != "darwin" {
		return false
	}

	target, err := parseCertificateFile(caCertPath)
	if err != nil {
		return false
	}

	out, err := exec.Command(
		"/usr/bin/security",
		"find-certificate",
		"-a",
		"-p",
		"-c", "Mil Abbr Tools Local CA",
		"/Library/Keychains/System.keychain",
	).Output()
	if err != nil {
		return false
	}

	rest := out
	for len(rest) > 0 {
		block, next := pem.Decode(rest)
		if block == nil {
			break
		}
		rest = next

		cert, err := x509.ParseCertificate(block.Bytes)
		if err == nil && bytes.Equal(cert.Raw, target.Raw) {
			return true
		}
	}

	return false
}

func platformCATrusted(caCertPath string) bool {
	switch runtime.GOOS {
	case "windows":
		return windowsCATrusted(caCertPath)
	case "darwin":
		return darwinCATrusted(caCertPath)
	default:
		return true
	}
}

func ensureDarwinCATrust(caCertPath string) error {
	if darwinCATrusted(caCertPath) {
		return nil
	}

	if os.Geteuid() != 0 {
		return errors.New("root privileges are required to repair the macOS System keychain trust")
	}

	// Remove stale Mil Abbr CA certificates with the same private product CN.
	// This avoids Office continuing to resolve an older CA after a CA rotation.
	for i := 0; i < 8; i++ {
		cmd := exec.Command(
			"/usr/bin/security",
			"delete-certificate",
			"-c", "Mil Abbr Tools Local CA",
			"/Library/Keychains/System.keychain",
		)
		if cmd.Run() != nil {
			break
		}
	}

	cmd := exec.Command(
		"/usr/bin/security",
		"add-trusted-cert",
		"-d",
		"-r", "trustRoot",
		"-k", "/Library/Keychains/System.keychain",
		caCertPath,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("security add-trusted-cert failed: %w (%s)", err, strings.TrimSpace(string(out)))
	}

	if !darwinCATrusted(caCertPath) {
		return errors.New("Mil Abbr CA was added but could not be verified in the macOS System keychain")
	}
	return nil
}

func ensurePlatformCATrust(caCertPath string) error {
	switch runtime.GOOS {
	case "windows":
		if windowsCATrusted(caCertPath) {
			return nil
		}

		// CurrentUser\\Root requires no machine-wide certificate deployment and is
		// the trust store used by the interactive Office/WebView2 user session.
		cmd := exec.Command("certutil.exe", "-user", "-addstore", "-f", "Root", caCertPath)
		out, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("certutil addstore failed: %w (%s)", err, strings.TrimSpace(string(out)))
		}
		if !windowsCATrusted(caCertPath) {
			return errors.New("Mil Abbr CA was added but could not be verified in CurrentUser Root")
		}
		return nil

	case "darwin":
		return ensureDarwinCATrust(caCertPath)

	default:
		return nil
	}
}

func certificateDaysRemaining(path string) int {
	cert, err := parseCertificateFile(path)
	if err != nil {
		return -1
	}
	return int(time.Until(cert.NotAfter).Hours() / 24)
}

func randomSerial() (*big.Int, error) {
	limit := new(big.Int).Lsh(big.NewInt(1), 128)
	return rand.Int(rand.Reader, limit)
}

func writeCert(path string, der []byte, mode os.FileMode) error {
	return os.WriteFile(path, pem.EncodeToMemory(&pem.Block{
		Type:  "CERTIFICATE",
		Bytes: der,
	}), mode)
}

func writeECKey(path string, key *ecdsa.PrivateKey, mode os.FileMode) error {
	der, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return err
	}
	return os.WriteFile(path, pem.EncodeToMemory(&pem.Block{
		Type:  "EC PRIVATE KEY",
		Bytes: der,
	}), mode)
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func serve(cfg config, certs certPaths) error {
	indexPath := filepath.Join(cfg.webDir, "index.html")
	if !fileExists(indexPath) {
		return fmt.Errorf("web app not found: %s (run npm run build and install again)", indexPath)
	}

	addr := fmt.Sprintf("127.0.0.1:%d", cfg.port)

	if runtimeAlreadyRunning(cfg.port) {
		log.Printf("%s is already running on https://localhost:%d", productName, cfg.port)
		return nil
	}

	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(healthPayload{
			Product:          productName,
			Version:          runtimeVersion,
			Status:           "ok",
			TLSDaysRemaining: certificateDaysRemaining(certs.serverCert),
			CADaysRemaining:  certificateDaysRemaining(certs.caCert),
			CATrusted:        platformCATrusted(certs.caCert),
		})
	})

	// Office command pages should not fall through to the React SPA. A dedicated,
	// tiny FunctionFile avoids starting a second copy of the full application and
	// makes ribbon command acquisition much more reliable on Windows.
	bridge := &pptBridge{}

	mux.Handle("/commands.html", securityHeaders(commandsHandler()))
	mux.Handle("/taskpane.html", securityHeaders(taskpaneHandler(cfg.webDir)))
	mux.Handle("/diagnostics", securityHeaders(diagnosticsHandler()))
	mux.Handle("/native/powerpoint-selection", securityHeaders(powerPointSelectionHandler(bridge)))
	mux.Handle("/native/powerpoint-replace", securityHeaders(powerPointReplaceHandler(bridge)))
	mux.Handle("/", securityHeaders(spaHandler(cfg.webDir)))

	tlsCert, err := tls.LoadX509KeyPair(certs.serverCert, certs.serverKey)
	if err != nil {
		return fmt.Errorf("load local HTTPS certificate: %w", err)
	}

	var liveTLSCert atomic.Value
	liveTLSCert.Store(&tlsCert)

	server := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second,
		TLSConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
			GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
				cert, _ := liveTLSCert.Load().(*tls.Certificate)
				if cert == nil {
					return nil, errors.New("local HTTPS certificate is not loaded")
				}
				return cert, nil
			},
		},
	}

	// Certificate maintenance is intentionally independent of Office. Every six
	// hours the runtime checks CA trust and expiry. If a leaf/CA is rotated, the
	// new leaf is loaded in memory without requiring a reboot or Office reinstall.
	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for range ticker.C {
			refreshed, err := ensureCertificates(cfg.dataDir)
			if err != nil {
				log.Printf("certificate maintenance: %v", err)
				continue
			}
			if err := ensurePlatformCATrust(refreshed.caCert); err != nil {
				log.Printf("certificate trust maintenance: %v", err)
				continue
			}
			refreshedTLS, err := tls.LoadX509KeyPair(refreshed.serverCert, refreshed.serverKey)
			if err != nil {
				log.Printf("reload local HTTPS certificate: %v", err)
				continue
			}
			liveTLSCert.Store(&refreshedTLS)
		}
	}()

	log.Printf("%s %s", productName, runtimeVersion)
	log.Printf("Serving %s", cfg.webDir)
	log.Printf("Task pane: https://localhost:%d/", cfg.port)
	log.Printf("Health: https://localhost:%d/health", cfg.port)

	err = server.ListenAndServeTLS("", "")
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}

	if err != nil && strings.Contains(strings.ToLower(err.Error()), "address already in use") {
		if runtimeAlreadyRunning(cfg.port) {
			return nil
		}
	}

	return err
}

func runtimeAlreadyRunning(port int) bool {
	pool := x509.NewCertPool()

	client := &http.Client{
		Timeout: 800 * time.Millisecond,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{
				InsecureSkipVerify: true, // localhost health probe only
				RootCAs:            pool,
			},
		},
	}

	resp, err := client.Get(fmt.Sprintf("https://localhost:%d/health", port))
	if err != nil {
		return false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if err != nil {
		return false
	}

	var payload healthPayload
	if json.Unmarshal(body, &payload) != nil {
		return false
	}

	return payload.Product == productName && payload.Status == "ok"
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func powerPointSelectionHandler(bridge *pptBridge) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeJSON(w, http.StatusMethodNotAllowed, pptBridgeResponse{
				OK: false, Error: "GET required",
			})
			return
		}

		if runtime.GOOS != "windows" {
			writeJSON(w, http.StatusNotImplemented, pptBridgeResponse{
				OK: false, Error: "PowerPoint native bridge is Windows-only",
			})
			return
		}

		raw, err := bridge.request(map[string]any{
			"action": "read",
		})
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, pptBridgeResponse{
				OK: false, Error: err.Error(),
			})
			return
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(raw)
	})
}

func powerPointReplaceHandler(bridge *pptBridge) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, pptBridgeResponse{
				OK: false, Error: "POST required",
			})
			return
		}

		if runtime.GOOS != "windows" {
			writeJSON(w, http.StatusNotImplemented, pptBridgeResponse{
				OK: false, Error: "PowerPoint native bridge is Windows-only",
			})
			return
		}

		var request map[string]any
		decoder := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
		if err := decoder.Decode(&request); err != nil {
			writeJSON(w, http.StatusBadRequest, pptBridgeResponse{
				OK: false, Error: "Invalid replacement payload",
			})
			return
		}

		request["action"] = "replace"

		raw, err := bridge.request(request)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, pptBridgeResponse{
				OK: false, Error: err.Error(),
			})
			return
		}

		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(raw)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

func commandsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Cache-Control" content="no-store">
<script src="https://officeapis.public.onecdn.static.microsoft/1/office.js"></script>
<script>
if (window.Office && Office.onReady) {
  Office.onReady(function () {});
}
</script>
</head>
<body></body>
</html>`)
	}
}

func taskpaneHandler(webDir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		index := filepath.Join(webDir, "index.html")
		if !fileExists(index) {
			http.Error(w, "Mil Abbr web app is missing.", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		http.ServeFile(w, r, index)
	}
}

func diagnosticsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mil Abbr Diagnostics</title>
<style>
body{font-family:Segoe UI,Arial,sans-serif;margin:28px;line-height:1.45}
.ok{color:#137333}.muted{color:#666}code{background:#f3f3f3;padding:2px 5px;border-radius:4px}
</style>
</head>
<body>
<h2>Mil Abbr Tools — Local Runtime</h2>
<p class="ok"><strong>HTTPS runtime is reachable.</strong></p>
<p>Runtime version: <code>`+runtimeVersion+`</code></p>
<p id="ua" class="muted"></p>
<p>If this page opens without a certificate warning but the Office task pane is blank,
the remaining issue is inside the Office WebView or application JavaScript rather than
the local HTTPS server.</p>
<script>document.getElementById('ua').textContent='Browser/WebView: '+navigator.userAgent;</script>
</body>
</html>`)
	}
}

func spaHandler(webDir string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := filepath.Clean("/" + r.URL.Path)
		relative := strings.TrimPrefix(clean, "/")

		if relative == "" || relative == "." {
			relative = "index.html"
		}

		full := filepath.Join(webDir, filepath.FromSlash(relative))

		if !withinDir(webDir, full) {
			http.Error(w, "Invalid path", http.StatusBadRequest)
			return
		}

		info, err := os.Stat(full)
		if err == nil && !info.IsDir() {
			setStaticCacheHeader(w, full)
			http.ServeFile(w, r, full)
			return
		}

		// Vite single-page fallback. This also lets a harmless FunctionFile
		// request resolve even if commands.html is not emitted separately.
		index := filepath.Join(webDir, "index.html")
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, index)
	})
}

func withinDir(root, target string) bool {
	rootAbs, err1 := filepath.Abs(root)
	targetAbs, err2 := filepath.Abs(target)
	if err1 != nil || err2 != nil {
		return false
	}

	rel, err := filepath.Rel(rootAbs, targetAbs)
	if err != nil {
		return false
	}

	return rel != ".." &&
		!strings.HasPrefix(rel, ".."+string(os.PathSeparator))
}

func setStaticCacheHeader(w http.ResponseWriter, path string) {
	ext := strings.ToLower(filepath.Ext(path))
	switch ext {
	case ".html":
		w.Header().Set("Cache-Control", "no-cache")
	case ".js", ".css", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".woff", ".woff2":
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	default:
		w.Header().Set("Cache-Control", "public, max-age=3600")
	}
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "Mil Abbr runtime error: "+format+"\n", args...)
	os.Exit(1)
}
