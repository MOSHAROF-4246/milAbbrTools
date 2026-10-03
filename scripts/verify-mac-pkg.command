#!/bin/bash
set -euo pipefail

VERSION="${MILABBR_VERSION:-1.1.0}"
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PKG="$PROJECT_DIR/release/MilAbbrTools-$VERSION-mac.pkg"

echo ""
echo "Mil Abbr Tools — Verify macOS Installer"
echo "======================================="
echo ""

[ -f "$PKG" ] || { echo "Package not found: $PKG"; exit 1; }

echo "Package:"
echo "  $PKG"
echo ""

pkgutil --check-signature "$PKG" || true

echo ""
echo "Required payload files:"
payload="$(pkgutil --payload-files "$PKG")"

required=(
  "Library/Application Support/MilAbbrTools/runtime/macos-amd64/milabbr-runtime"
  "Library/Application Support/MilAbbrTools/runtime/macos-arm64/milabbr-runtime"
  "Library/Application Support/MilAbbrTools/manifest/manifest-office.xml"
  "Library/Application Support/MilAbbrTools/tools/repair-root.sh"
  "Library/Application Support/MilAbbrTools/tools/uninstall-root.sh"
  "Applications/Mil Abbr Tools/Check Mil Abbr Tools.command"
  "Applications/Mil Abbr Tools/Activate Mil Abbr Tools.command"
  "Applications/Mil Abbr Tools/Repair Mil Abbr Tools.command"
  "Applications/Mil Abbr Tools/Repair Home Ribbon.command"
  "Applications/Mil Abbr Tools/Uninstall Mil Abbr Tools.command"
  "Applications/Mil Abbr Tools/README - macOS Local Edition.txt"
)

fail=0
for item in "${required[@]}"; do
  if printf '%s\n' "$payload" | grep -Fq "$item"; then
    echo "[PASS] $item"
  else
    echo "[FAIL] $item"
    fail=$((fail+1))
  fi
done

echo ""
if [ "$fail" -eq 0 ]; then
  echo "ALL MAC PACKAGE CHECKS PASSED"
  exit 0
fi

echo "$fail MAC PACKAGE CHECK(S) FAILED"
exit 1
