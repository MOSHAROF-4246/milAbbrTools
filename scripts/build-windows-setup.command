#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PACKAGING="$PROJECT_DIR/packaging/windows"
WORK="$PROJECT_DIR/.build/windows-final-setup"
RELEASE="$PROJECT_DIR/release"
VERSION="${MILABBR_VERSION:-1.0.0}"

printf '\nMil Abbr Tools — Final Windows Installer Builder\n'
printf '================================================\n\n'
printf 'Version: %s\n\n' "$VERSION"

for tool in npm node; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "ERROR: $tool is required on the developer machine."
    exit 1
  fi
done

if [ ! -x /usr/bin/zip ] || [ ! -x /usr/bin/unzip ]; then
  echo "ERROR: macOS zip/unzip utilities were not found."
  exit 1
fi

for f in \
  "$PACKAGING/bin/milabbr-runtime-windows-amd64.exe" \
  "$PACKAGING/bin/milabbr-runtime-windows-arm64.exe" \
  "$PACKAGING/setup-stub/setup-stub-amd64.exe" \
  "$PACKAGING/setup-stub/setup-stub-arm64.exe" \
  "$PACKAGING/manifest/manifest-office-windows.xml" \
  "$PACKAGING/build-setup.mjs" \
  "$PACKAGING/verify-setup.mjs"
do
  if [ ! -f "$f" ]; then
    echo "ERROR: Missing packaging file:"
    echo "  $f"
    exit 1
  fi
done

echo "[1/6] Building current Mil Abbr web app..."
cd "$PROJECT_DIR"
npm run build

if [ ! -f "$PROJECT_DIR/dist/index.html" ]; then
  echo "ERROR: dist/index.html was not created."
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$WORK" "$RELEASE"

build_one() {
  local arch="$1"
  local stub="$2"
  local runtime="$3"
  local output="$4"
  local payload="$WORK/payload-$arch"
  local zipfile="$WORK/payload-$arch.zip"

  echo "[2/6] Preparing $arch payload..."
  rm -rf "$payload" "$zipfile"
  mkdir -p "$payload/web" "$payload/manifest" "$payload/Catalog"

  cp -R "$PROJECT_DIR/dist/." "$payload/web/"
  cp "$runtime" "$payload/milabbr-runtime.exe"
  cp "$PACKAGING/manifest/manifest-office-windows.xml" \
    "$payload/manifest/manifest-office-windows.xml"
  cp "$PACKAGING/manifest/manifest-office-windows.xml" \
    "$payload/Catalog/MilAbbrTools.xml"
  printf '%s\n' "$VERSION" > "$payload/version.txt"

  echo "[3/6] Compressing $arch payload..."
  (cd "$payload" && /usr/bin/zip -qry "$zipfile" .)

  echo "[4/6] Creating $arch Setup.exe..."
  node "$PACKAGING/build-setup.mjs" "$stub" "$zipfile" "$output"
  chmod +x "$output" || true

  echo "[5/6] Verifying $arch Setup.exe..."
  node "$PACKAGING/verify-setup.mjs" "$output"

  echo "[6/6] Calculating SHA-256..."
  /usr/bin/shasum -a 256 "$output" > "$output.sha256"
}

build_one \
  "x64" \
  "$PACKAGING/setup-stub/setup-stub-amd64.exe" \
  "$PACKAGING/bin/milabbr-runtime-windows-amd64.exe" \
  "$RELEASE/MilAbbrTools-Setup-$VERSION-x64.exe"

build_one \
  "ARM64" \
  "$PACKAGING/setup-stub/setup-stub-arm64.exe" \
  "$PACKAGING/bin/milabbr-runtime-windows-arm64.exe" \
  "$RELEASE/MilAbbrTools-Setup-$VERSION-ARM64.exe"

cp "$RELEASE/MilAbbrTools-Setup-$VERSION-x64.exe" \
   "$RELEASE/MilAbbrTools-Setup.exe"
cp "$RELEASE/MilAbbrTools-Setup-$VERSION-x64.exe.sha256" \
   "$RELEASE/MilAbbrTools-Setup.exe.sha256"

echo ""
echo "WINDOWS RELEASE CANDIDATE READY"
echo "--------------------------------"
echo "Intel/AMD Windows:"
echo "  $RELEASE/MilAbbrTools-Setup.exe"
echo ""
echo "ARM64 Windows:"
echo "  $RELEASE/MilAbbrTools-Setup-$VERSION-ARM64.exe"
echo ""
echo "The installer contains the production Vite build, Runtime 26.3.0,"
echo "stable Office manifest, Shared Folder catalog manifest, repair engine,"
echo "and WebView2 prerequisite handling."
echo ""
open -R "$RELEASE/MilAbbrTools-Setup.exe" >/dev/null 2>&1 || true
