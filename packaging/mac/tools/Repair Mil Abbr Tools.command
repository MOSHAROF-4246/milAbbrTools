#!/bin/bash

ROOT_REPAIR="/Library/Application Support/MilAbbrTools/tools/repair-root.sh"

if [ ! -f "$ROOT_REPAIR" ]; then
  osascript -e 'display alert "Mil Abbr Tools" message "Repair files are missing. Reinstall Mil Abbr Tools." as critical'
  exit 1
fi

if pgrep -x "Microsoft Word" >/dev/null 2>&1 || \
   pgrep -x "Microsoft PowerPoint" >/dev/null 2>&1; then
  osascript -e 'display alert "Mil Abbr Tools" message "Please quit Microsoft Word and PowerPoint completely, then run Repair Mil Abbr Tools again." as warning'
  exit 1
fi

escaped="$(printf '%q' "$ROOT_REPAIR")"

osascript <<APPLESCRIPT
try
  do shell script "$escaped" with administrator privileges
  display alert "Mil Abbr Tools" message "Repair completed successfully. Open Word or PowerPoint again." as informational
on error errText
  display alert "Mil Abbr Tools" message errText as critical
end try
APPLESCRIPT
