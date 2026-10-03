#!/bin/bash
set -euo pipefail

ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"
APP_DIR="/Library/Application Support/MilAbbrTools"
RUNTIME="$APP_DIR/milabbr-runtime"

console_user="$(stat -f "%Su" /dev/console 2>/dev/null || true)"
if [ -z "$console_user" ] || [ "$console_user" = "root" ] || [ "$console_user" = "loginwindow" ]; then
  osascript -e 'display alert "Mil Abbr Tools" message "No logged-in desktop user was detected." as critical'
  exit 1
fi

user_home="$(dscl . -read "/Users/$console_user" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
WORD_MANIFEST="$user_home/Library/Containers/com.microsoft.Word/Data/Documents/wef/manifest-office.xml"
PPT_MANIFEST="$user_home/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/manifest-office.xml"

runtime_ok="No"
if /usr/bin/curl --silent --fail "https://localhost:34781/health" >/dev/null 2>&1; then
  runtime_ok="Yes"
elif /usr/bin/curl --silent --fail --insecure "https://localhost:34781/health" >/dev/null 2>&1; then
  runtime_ok="Running, but certificate trust needs Repair"
fi

word_manifest="Missing"
ppt_manifest="Missing"

if [ -f "$WORD_MANIFEST" ] && grep -Fq "<Id>$ADDIN_ID</Id>" "$WORD_MANIFEST" 2>/dev/null; then
  word_manifest="Installed"
fi

if [ -f "$PPT_MANIFEST" ] && grep -Fq "<Id>$ADDIN_ID</Id>" "$PPT_MANIFEST" 2>/dev/null; then
  ppt_manifest="Installed"
fi

message="Mil Abbr Tools is installed locally on this Mac.

Runtime: $runtime_ok
Word manifest: $word_manifest
PowerPoint manifest: $ppt_manifest

On macOS, local Office add-ins are shown as Developer/Sideloaded add-ins. After a full Office restart, the Home ribbon button may need to be activated again.

In Word or PowerPoint:
Home → Add-ins → Developer Add-ins → Mil Abbr Tools

Then open Mil Abbr Tools once. Normal tool use remains local/offline."

choice="$(osascript -e 'button returned of (display alert "Activate Mil Abbr Tools" message '"'"$message"'"' buttons {"Cancel","Open PowerPoint","Open Word"} default button "Open Word" cancel button "Cancel" as informational)' 2>/dev/null || true)"

case "$choice" in
  "Open Word")
    open -a "Microsoft Word" || true
    ;;
  "Open PowerPoint")
    open -a "Microsoft PowerPoint" || true
    ;;
  *)
    exit 0
    ;;
esac

sleep 1

osascript -e 'display alert "Mil Abbr Tools" message "In Office, use: Home → Add-ins → Developer Add-ins → Mil Abbr Tools. This activation may be needed again after a full Office restart on macOS." as informational'
