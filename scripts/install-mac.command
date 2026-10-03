#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_DIR="${MILABBR_PROJECT_DIR:-$HOME/mil-abbr-tools}"

ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"
ADDIN_NAME="Mil Abbr Tools"
MANIFEST_NAME="manifest-office.xml"

APP_DIR="$HOME/Library/Application Support/MilAbbrTools"
DATA_DIR="$APP_DIR/data"
WEB_DIR="$APP_DIR/web"
RUNTIME="$APP_DIR/milabbr-runtime"
INSTALL_MARKER="$APP_DIR/.persistent-addin-installed"

PLIST="$HOME/Library/LaunchAgents/com.milabbr.tools.runtime.plist"
LOG_DIR="$HOME/Library/Logs/MilAbbrTools"

WORD_WEF="$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef"
PPT_WEF="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"

is_milabbr_manifest() {
  local file="$1"
  [ -f "$file" ] || return 1

  grep -Fq "<Id>$ADDIN_ID</Id>" "$file" 2>/dev/null && return 0
  grep -Fq 'DefaultValue="Mil Abbr Tools"' "$file" 2>/dev/null && return 0

  return 1
}

remove_duplicate_milabbr_manifests() {
  local wef="$1"
  local keep="$2"
  local file

  [ -d "$wef" ] || return 0

  while IFS= read -r -d '' file; do
    if [ "$file" = "$keep" ]; then
      continue
    fi

    if is_milabbr_manifest "$file"; then
      echo "  Removing duplicate Mil Abbr manifest:"
      echo "    $file"
      rm -f "$file"
    fi
  done < <(find "$wef" -maxdepth 1 -type f \( -name "*.xml" -o -name "*.manifest" \) -print0 2>/dev/null)
}

install_persistent_manifest() {
  local source_manifest="$1"
  local wef="$2"
  local target="$wef/$MANIFEST_NAME"

  mkdir -p "$wef"

  remove_duplicate_milabbr_manifests "$wef" "$target"

  cp "$source_manifest" "$target"
  chmod 644 "$target"

  if ! grep -Fq "<Id>$ADDIN_ID</Id>" "$target"; then
    echo "ERROR: Installed manifest has the wrong Add-in ID:"
    echo "  $target"
    return 1
  fi
}

resolve_login_keychain() {
  local candidate
  local default_keychain

  for candidate in \
    "$HOME/Library/Keychains/login.keychain-db" \
    "$HOME/Library/Keychains/login.keychain"
  do
    if [ -f "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  default_keychain="$(
    security default-keychain -d user 2>/dev/null \
      | sed -e 's/^[[:space:]]*"//' -e 's/"[[:space:]]*$//' \
      || true
  )"

  if [ -n "$default_keychain" ] && [ -f "$default_keychain" ]; then
    printf '%s\n' "$default_keychain"
    return 0
  fi

  return 1
}


SOURCE_MANIFEST="$PACKAGE_DIR/manifest/manifest-office-local.xml"

echo ""
echo "Mil Abbr Tools — One-Time Persistent Installer"
echo "==============================================="
echo ""

if [ ! -f "$PROJECT_DIR/dist/index.html" ]; then
  echo "ERROR: Built app not found:"
  echo "  $PROJECT_DIR/dist/index.html"
  echo ""
  echo "Run:"
  echo "  cd \"$PROJECT_DIR\""
  echo "  npm run build"
  exit 1
fi

if [ ! -f "$SOURCE_MANIFEST" ]; then
  echo "ERROR: Production manifest not found:"
  echo "  $SOURCE_MANIFEST"
  exit 1
fi

ARCH="$(uname -m)"
case "$ARCH" in
  arm64)
    SOURCE_RUNTIME="$PROJECT_DIR/bin/macos-arm64/milabbr-runtime"
    ;;
  x86_64)
    SOURCE_RUNTIME="$PROJECT_DIR/bin/macos-amd64/milabbr-runtime"
    ;;
  *)
    echo "ERROR: Unsupported Mac architecture: $ARCH"
    exit 1
    ;;
esac

if [ ! -f "$SOURCE_RUNTIME" ]; then
  echo "ERROR: Native runtime was not found:"
  echo "  $SOURCE_RUNTIME"
  echo ""
  echo "Keep the Step 25A bin folder in:"
  echo "  $PROJECT_DIR/bin"
  exit 1
fi

mkdir -p "$APP_DIR" "$DATA_DIR" "$WEB_DIR" "$LOG_DIR"
mkdir -p "$HOME/Library/LaunchAgents"

echo "[1/7] Installing local Mil Abbr web app..."
rm -rf "$WEB_DIR.new"
mkdir -p "$WEB_DIR.new"
cp -R "$PROJECT_DIR/dist/." "$WEB_DIR.new/"

rm -rf "$WEB_DIR.old"
if [ -d "$WEB_DIR" ]; then
  mv "$WEB_DIR" "$WEB_DIR.old"
fi
mv "$WEB_DIR.new" "$WEB_DIR"
rm -rf "$WEB_DIR.old"

echo "[2/7] Installing native runtime..."
cp "$SOURCE_RUNTIME" "$RUNTIME"
chmod 755 "$RUNTIME"

echo "[3/7] Preparing HTTPS certificate..."
"$RUNTIME" --init-cert --data-dir "$DATA_DIR"

CA_CERT="$DATA_DIR/certs/milabbr-local-ca.crt"

if [ ! -f "$CA_CERT" ]; then
  echo "ERROR: Local CA certificate was not created."
  exit 1
fi

echo "[4/7] Trusting Mil Abbr certificate..."

if LOGIN_KEYCHAIN="$(resolve_login_keychain)"; then
  echo "  Using login keychain:"
  echo "    $LOGIN_KEYCHAIN"

  security delete-certificate \
    -c "Mil Abbr Tools Local CA" \
    "$LOGIN_KEYCHAIN" >/dev/null 2>&1 || true

  if ! security add-trusted-cert \
      -r trustRoot \
      -k "$LOGIN_KEYCHAIN" \
      "$CA_CERT"; then
    echo "  Login keychain trust failed; using System keychain."
    sudo security add-trusted-cert \
      -d \
      -r trustRoot \
      -k "/Library/Keychains/System.keychain" \
      "$CA_CERT"
  fi
else
  echo "  Using System keychain."
  sudo security add-trusted-cert \
    -d \
    -r trustRoot \
    -k "/Library/Keychains/System.keychain" \
    "$CA_CERT"
fi

echo "[5/7] Installing auto-start runtime..."

launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1 || true

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.milabbr.tools.runtime</string>

  <key>ProgramArguments</key>
  <array>
    <string>$RUNTIME</string>
    <string>--serve</string>
    <string>--data-dir</string>
    <string>$DATA_DIR</string>
    <string>--web-dir</string>
    <string>$WEB_DIR</string>
    <string>--port</string>
    <string>34781</string>
  </array>

  <key>RunAtLoad</key>
  <true/>

  <key>KeepAlive</key>
  <true/>

  <key>ThrottleInterval</key>
  <integer>5</integer>

  <key>StandardOutPath</key>
  <string>$LOG_DIR/runtime.log</string>

  <key>StandardErrorPath</key>
  <string>$LOG_DIR/runtime-error.log</string>
</dict>
</plist>
PLIST

chmod 644 "$PLIST"
launchctl bootstrap "gui/$(id -u)" "$PLIST"

echo "[6/7] Installing ONE persistent add-in identity..."

install_persistent_manifest "$SOURCE_MANIFEST" "$WORD_WEF"
install_persistent_manifest "$SOURCE_MANIFEST" "$PPT_WEF"

echo "[7/7] Verifying local runtime..."

READY=0
for i in {1..24}; do
  if /usr/bin/curl \
    --silent \
    --fail \
    --insecure \
    "https://localhost:34781/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.25
done

if [ "$READY" -ne 1 ]; then
  echo "WARNING: Runtime did not respond yet."
  echo "Check:"
  echo "  $LOG_DIR/runtime.log"
  echo "  $LOG_DIR/runtime-error.log"
else
  /usr/bin/curl \
    --silent \
    --insecure \
    "https://localhost:34781/health"
  echo ""
fi

cat > "$INSTALL_MARKER" <<MARKER
Mil Abbr Tools persistent add-in
Add-in ID: $ADDIN_ID
Installed: $(date)
Word manifest: $WORD_WEF/$MANIFEST_NAME
PowerPoint manifest: $PPT_WEF/$MANIFEST_NAME
MARKER

echo ""
echo "ONE-TIME INSTALLATION COMPLETE"
echo "------------------------------"
echo "Add-in ID: $ADDIN_ID"
echo "Runtime: auto-start enabled"
echo "Word: persistent manifest installed"
echo "PowerPoint: persistent manifest installed"
echo ""
echo "Completely quit Word and PowerPoint once, then reopen them."
echo ""
echo "After that:"
echo "  - do NOT re-add Mil Abbr from Add-ins"
echo "  - do NOT run npm run preview"
echo "  - future code updates use scripts/update-mac.command"
echo ""
