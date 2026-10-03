#!/bin/bash
set -euo pipefail

ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"
PKG_ID="com.milabbr.tools.local.pkg"
DAEMON_ID="com.milabbr.tools.runtime"

APP_DIR="/Library/Application Support/MilAbbrTools"
PLIST="/Library/LaunchDaemons/$DAEMON_ID.plist"

is_milabbr_manifest() {
  local file="$1"
  [ -f "$file" ] || return 1
  grep -Fq "<Id>$ADDIN_ID</Id>" "$file" 2>/dev/null && return 0
  grep -Fq 'DefaultValue="Mil Abbr Tools"' "$file" 2>/dev/null && return 0
  return 1
}

remove_manifests_for_home() {
  local home="$1"
  local wef
  local file

  for wef in \
    "$home/Library/Containers/com.microsoft.Word/Data/Documents/wef" \
    "$home/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"
  do
    [ -d "$wef" ] || continue
    while IFS= read -r -d '' file; do
      if is_milabbr_manifest "$file"; then
        rm -f "$file"
      fi
    done < <(find "$wef" -maxdepth 1 -type f \( -name "*.xml" -o -name "*.manifest" \) -print0 2>/dev/null)
  done
}

launchctl bootout system "$PLIST" >/dev/null 2>&1 || true
pkill -f "$APP_DIR/milabbr-runtime" >/dev/null 2>&1 || true
rm -f "$PLIST"

security delete-certificate -c "Mil Abbr Tools Local CA" "/Library/Keychains/System.keychain" >/dev/null 2>&1 || true

for home in /Users/*; do
  [ -d "$home" ] || continue
  [ "$(basename "$home")" = "Shared" ] && continue
  remove_manifests_for_home "$home"

  old_agent="$home/Library/LaunchAgents/$DAEMON_ID.plist"
  rm -f "$old_agent"
done

rm -rf "$APP_DIR"
rm -rf "/Applications/Mil Abbr Tools"

pkgutil --forget "$PKG_ID" >/dev/null 2>&1 || true

exit 0
