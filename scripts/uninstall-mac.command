#!/bin/bash
set -euo pipefail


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
echo "Mil Abbr Tools — Complete Uninstall"
echo "==================================="
echo ""

launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1 || true
rm -f "$PLIST"

for WEF in "$WORD_WEF" "$PPT_WEF"; do
  if [ -d "$WEF" ]; then
    while IFS= read -r -d '' FILE; do
      if is_milabbr_manifest "$FILE"; then
        rm -f "$FILE"
      fi
    done < <(find "$WEF" -maxdepth 1 -type f \( -name "*.xml" -o -name "*.manifest" \) -print0 2>/dev/null)
  fi
done

if LOGIN_KEYCHAIN="$(resolve_login_keychain)"; then
  security delete-certificate \
    -c "Mil Abbr Tools Local CA" \
    "$LOGIN_KEYCHAIN" >/dev/null 2>&1 || true
fi

sudo security delete-certificate \
  -c "Mil Abbr Tools Local CA" \
  "/Library/Keychains/System.keychain" >/dev/null 2>&1 || true

rm -rf "$APP_DIR"

echo ""
echo "UNINSTALL COMPLETE"
echo "Restart Word and PowerPoint."
echo ""
