#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
VERSION="${MILABBR_VERSION:-1.0.0}"
SETUP="$PROJECT_DIR/release/MilAbbrTools-Setup-$VERSION-x64.exe"

if [ ! -f "$SETUP" ]; then
  SETUP="$PROJECT_DIR/release/MilAbbrTools-Setup.exe"
fi
if [ ! -f "$SETUP" ]; then
  echo "Setup.exe not found. Run scripts/build-windows-setup.command first."
  exit 1
fi

file "$SETUP" || true
node "$PROJECT_DIR/packaging/windows/verify-setup.mjs" "$SETUP"
/usr/bin/shasum -a 256 "$SETUP"
