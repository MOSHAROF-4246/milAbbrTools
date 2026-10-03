#!/bin/bash
set -euo pipefail

ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"
SOURCE_MANIFEST="/Library/Application Support/MilAbbrTools/manifest/manifest-office.xml"

if pgrep -x "Microsoft Word" >/dev/null 2>&1 || \
   pgrep -x "Microsoft PowerPoint" >/dev/null 2>&1; then
  osascript -e 'display alert "Mil Abbr Tools" message "Please quit Microsoft Word and PowerPoint completely, then run Repair Home Ribbon again." as warning'
  exit 1
fi

choice="$(osascript -e 'button returned of (display alert "Mil Abbr Tools — Home Ribbon Repair" message "Use this only if Mil Abbr Tools is missing from the Office Home ribbon after normal Repair. This will clear Office add-in cache data for Word/PowerPoint on this Mac user." buttons {"Cancel","Continue"} default button "Continue" cancel button "Cancel" as warning)' 2>/dev/null || true)"
[ "$choice" = "Continue" ] || exit 0

console_user="$(stat -f "%Su" /dev/console 2>/dev/null || true)"
if [ -z "$console_user" ] || [ "$console_user" = "root" ] || [ "$console_user" = "loginwindow" ]; then
  osascript -e 'display alert "Mil Abbr Tools" message "No logged-in desktop user was detected." as critical'
  exit 1
fi

user_home="$(dscl . -read "/Users/$console_user" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
user_group="$(id -gn "$console_user")"

repair_manifest() {
  local wef="$1"
  local target="$wef/manifest-office.xml"
  local file
  mkdir -p "$wef"

  while IFS= read -r -d '' file; do
    [ "$file" = "$target" ] && continue
    if grep -Fq "<Id>$ADDIN_ID</Id>" "$file" 2>/dev/null || \
       grep -Fq 'DefaultValue="Mil Abbr Tools"' "$file" 2>/dev/null; then
      rm -f "$file"
    fi
  done < <(find "$wef" -maxdepth 1 -type f \( -name "*.xml" -o -name "*.manifest" \) -print0 2>/dev/null)

  cp "$SOURCE_MANIFEST" "$target"
  chown "$console_user:$user_group" "$target"
  chmod 644 "$target"
}

repair_manifest "$user_home/Library/Containers/com.microsoft.Word/Data/Documents/wef"
repair_manifest "$user_home/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"

for path in \
  "$user_home/Library/Containers/com.Microsoft.OsfWebHost/Data/Library/Caches" \
  "$user_home/Library/Containers/com.microsoft.Word/Data/Library/Application Support/Microsoft/Office/16.0/Wef" \
  "$user_home/Library/Containers/com.microsoft.Powerpoint/Data/Library/Application Support/Microsoft/Office/16.0/Wef"
do
  if [ -d "$path" ]; then
    find "$path" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
  fi
done

osascript -e 'display alert "Mil Abbr Tools" message "Home Ribbon repair is complete. Open Word and PowerPoint again." as informational'
