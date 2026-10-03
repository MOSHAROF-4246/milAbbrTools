#!/bin/bash

ROOT_UNINSTALLER="/Library/Application Support/MilAbbrTools/tools/uninstall-root.sh"

if [ ! -f "$ROOT_UNINSTALLER" ]; then
  osascript -e 'display alert "Mil Abbr Tools" message "The uninstaller is missing." as critical'
  exit 1
fi

if pgrep -x "Microsoft Word" >/dev/null 2>&1 || \
   pgrep -x "Microsoft PowerPoint" >/dev/null 2>&1; then
  osascript -e 'display alert "Mil Abbr Tools" message "Please quit Microsoft Word and PowerPoint completely before uninstalling." as warning'
  exit 1
fi

escaped="$(printf '%q' "$ROOT_UNINSTALLER")"

osascript <<APPLESCRIPT
try
  do shell script "$escaped" with administrator privileges
  display alert "Mil Abbr Tools" message "Uninstall complete. You can reopen Word and PowerPoint." as informational
on error errText
  display alert "Mil Abbr Tools" message errText as critical
end try
APPLESCRIPT
