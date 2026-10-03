#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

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
echo "Mil Abbr Tools — Repair Persistent Add-in"
echo "========================================="
echo ""

if [ ! -f "$SOURCE_MANIFEST" ]; then
  echo "ERROR: Manifest not found:"
  echo "  $SOURCE_MANIFEST"
  exit 1
fi

echo "[1/2] Repairing Word manifest..."
install_persistent_manifest "$SOURCE_MANIFEST" "$WORD_WEF"

echo "[2/2] Repairing PowerPoint manifest..."
install_persistent_manifest "$SOURCE_MANIFEST" "$PPT_WEF"

echo ""
echo "REPAIR COMPLETE"
echo "---------------"
echo "Add-in ID remains:"
echo "  $ADDIN_ID"
echo ""
echo "Quit Word/PowerPoint completely and reopen them."
echo "Do not manually Add Mil Abbr again."
echo ""
