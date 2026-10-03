#!/bin/bash
set -euo pipefail

ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"
DAEMON_ID="com.milabbr.tools.runtime"

APP_DIR="/Library/Application Support/MilAbbrTools"
DATA_DIR="$APP_DIR/data"
WEB_DIR="$APP_DIR/web"
RUNTIME="$APP_DIR/milabbr-runtime"
SOURCE_MANIFEST="$APP_DIR/manifest/manifest-office.xml"
PLIST="/Library/LaunchDaemons/$DAEMON_ID.plist"
LOG_DIR="/Library/Logs/MilAbbrTools"

[ -x "$RUNTIME" ] || { echo "Mil Abbr runtime is missing. Reinstall Mil Abbr Tools."; exit 1; }
[ -f "$SOURCE_MANIFEST" ] || { echo "Mil Abbr manifest is missing. Reinstall Mil Abbr Tools."; exit 1; }
[ -f "$WEB_DIR/index.html" ] || { echo "Mil Abbr web app is missing. Reinstall Mil Abbr Tools."; exit 1; }

mkdir -p "$DATA_DIR" "$LOG_DIR"

# Repair TLS files and exact System-keychain trust.
"$RUNTIME" --init-cert --data-dir "$DATA_DIR"

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$DAEMON_ID</string>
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
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$LOG_DIR/runtime.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/runtime-error.log</string>
</dict>
</plist>
PLIST

chown root:wheel "$PLIST"
chmod 644 "$PLIST"

launchctl bootout system "$PLIST" >/dev/null 2>&1 || true
launchctl bootstrap system "$PLIST"
launchctl kickstart -k "system/$DAEMON_ID" >/dev/null 2>&1 || true

console_user="$(stat -f "%Su" /dev/console 2>/dev/null || true)"
if [ -n "$console_user" ] && [ "$console_user" != "root" ] && [ "$console_user" != "loginwindow" ]; then
  user_home="$(dscl . -read "/Users/$console_user" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
  user_group="$(id -gn "$console_user")"

  install_manifest() {
    local wef="$1"
    local target="$wef/manifest-office.xml"
    local f
    mkdir -p "$wef"

    while IFS= read -r -d '' f; do
      [ "$f" = "$target" ] && continue
      if grep -Fq "<Id>$ADDIN_ID</Id>" "$f" 2>/dev/null || \
         grep -Fq 'DefaultValue="Mil Abbr Tools"' "$f" 2>/dev/null; then
        rm -f "$f"
      fi
    done < <(find "$wef" -maxdepth 1 -type f \( -name "*.xml" -o -name "*.manifest" \) -print0 2>/dev/null)

    cp "$SOURCE_MANIFEST" "$target"
    chown "$console_user:$user_group" "$target"
    chmod 644 "$target"
  }

  install_manifest "$user_home/Library/Containers/com.microsoft.Word/Data/Documents/wef"
  install_manifest "$user_home/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"
fi

for i in {1..40}; do
  if /usr/bin/curl --silent --fail "https://localhost:34781/health" >/dev/null 2>&1; then
    exit 0
  fi
  sleep 0.25
done

echo "Mil Abbr runtime did not become healthy. Check $LOG_DIR/runtime-error.log"
exit 1
