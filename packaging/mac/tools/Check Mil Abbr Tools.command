#!/bin/bash

APP_DIR="/Library/Application Support/MilAbbrTools"
RUNTIME="$APP_DIR/milabbr-runtime"
DAEMON_ID="com.milabbr.tools.runtime"
ADDIN_ID="3d07f855-bbda-4d92-91d2-69a7a925bc58"

console_user="$(stat -f "%Su" /dev/console 2>/dev/null || true)"
user_home=""
if [ -n "$console_user" ] && [ "$console_user" != "root" ] && [ "$console_user" != "loginwindow" ]; then
  user_home="$(dscl . -read "/Users/$console_user" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
fi

echo "Mil Abbr Tools — Status"
echo "======================="
echo ""

if [ -x "$RUNTIME" ]; then
  echo "Runtime binary:"
  "$RUNTIME" --version 2>/dev/null || true
else
  echo "Runtime binary: MISSING"
fi

echo ""

if /usr/bin/curl --silent --fail "https://localhost:34781/health"; then
  echo ""
  echo "HTTPS / certificate trust: OK"
elif /usr/bin/curl --silent --fail --insecure "https://localhost:34781/health"; then
  echo ""
  echo "Runtime: RUNNING"
  echo "HTTPS / certificate trust: NEEDS REPAIR"
else
  echo "Runtime: NOT RESPONDING"
fi

echo ""

if launchctl print "system/$DAEMON_ID" >/dev/null 2>&1; then
  echo "Auto-start: LOADED"
else
  echo "Auto-start: NOT LOADED"
fi

echo ""

if [ -n "$user_home" ]; then
  word_manifest="$user_home/Library/Containers/com.microsoft.Word/Data/Documents/wef/manifest-office.xml"
  ppt_manifest="$user_home/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef/manifest-office.xml"

  if [ -f "$word_manifest" ] && grep -Fq "<Id>$ADDIN_ID</Id>" "$word_manifest" 2>/dev/null; then
    echo "Word manifest: INSTALLED"
  else
    echo "Word manifest: MISSING"
  fi

  if [ -f "$ppt_manifest" ] && grep -Fq "<Id>$ADDIN_ID</Id>" "$ppt_manifest" 2>/dev/null; then
    echo "PowerPoint manifest: INSTALLED"
  else
    echo "PowerPoint manifest: MISSING"
  fi
fi

echo ""
echo "Office acquisition mode: LOCAL SIDELOAD / DEVELOPER ADD-IN"
echo "macOS note: after a full Office restart, Home ribbon activation may be required again."
echo "Use: Home → Add-ins → Developer Add-ins → Mil Abbr Tools"

echo ""
echo "Package:"
pkgutil --pkg-info com.milabbr.tools.local.pkg 2>/dev/null || echo "  receipt not found"

echo ""
echo "Add-in ID:"
echo "  $ADDIN_ID"
echo ""
echo "Close this window when finished."
read -r _
