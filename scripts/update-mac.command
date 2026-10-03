#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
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


echo ""
echo "Mil Abbr Tools — Code Update"
echo "============================"
echo ""
echo "This updater does NOT touch the Office manifest."
echo "The add-in stays installed with the same permanent ID."
echo ""

if [ ! -f "$PROJECT_DIR/package.json" ]; then
  echo "ERROR: Project not found:"
  echo "  $PROJECT_DIR"
  exit 1
fi

if [ ! -x "$RUNTIME" ]; then
  echo "ERROR: Mil Abbr runtime is not installed."
  echo "Run the one-time installer first."
  exit 1
fi

echo "[1/4] Building latest source..."
cd "$PROJECT_DIR"
npm run build

if [ ! -f "$PROJECT_DIR/dist/index.html" ]; then
  echo "ERROR: Build completed without dist/index.html"
  exit 1
fi

echo "[2/4] Updating local web files atomically..."
rm -rf "$WEB_DIR.new"
mkdir -p "$WEB_DIR.new"
cp -R "$PROJECT_DIR/dist/." "$WEB_DIR.new/"

rm -rf "$WEB_DIR.old"
if [ -d "$WEB_DIR" ]; then
  mv "$WEB_DIR" "$WEB_DIR.old"
fi
mv "$WEB_DIR.new" "$WEB_DIR"
rm -rf "$WEB_DIR.old"

echo "[3/4] Restarting local runtime..."
launchctl kickstart -k "gui/$(id -u)/com.milabbr.tools.runtime" >/dev/null 2>&1 || true

echo "[4/4] Verifying..."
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
  echo "WARNING: Runtime did not answer yet."
  echo "Check:"
  echo "  $LOG_DIR/runtime.log"
  echo "  $LOG_DIR/runtime-error.log"
  exit 1
fi

echo ""
echo "UPDATE COMPLETE"
echo "---------------"
echo "Mil Abbr remains installed in Word and PowerPoint."
echo "No Add-ins -> Add step is required."
echo ""
echo "If an Office task pane is already open, close/reopen that pane once."
echo ""
