#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

PKG_ID="com.milabbr.tools.local.pkg"
VERSION="${MILABBR_VERSION:-1.1.0}"
IDENTITY="${MILABBR_INSTALLER_IDENTITY:-}"

PACKAGING="$PROJECT_DIR/packaging/mac"
WORK="$PROJECT_DIR/.build/mac-pkg"
PAYLOAD="$WORK/payload"
SCRIPTS="$WORK/scripts"
RELEASE="$PROJECT_DIR/release"
OUTPUT="$RELEASE/MilAbbrTools-$VERSION-mac.pkg"

echo ""
echo "Mil Abbr Tools — Fresh macOS Installer"
echo "======================================"
echo "Package version: $VERSION"
echo ""

if [ "$(uname -s)" != "Darwin" ]; then
  echo "ERROR: Run this builder on macOS."
  exit 1
fi

command -v pkgbuild >/dev/null 2>&1 || {
  echo "ERROR: pkgbuild is unavailable. Run: xcode-select --install"
  exit 1
}

command -v npm >/dev/null 2>&1 || {
  echo "ERROR: npm is required on the developer Mac."
  exit 1
}

for required in \
  "$PROJECT_DIR/bin/macos-amd64/milabbr-runtime" \
  "$PROJECT_DIR/bin/macos-arm64/milabbr-runtime" \
  "$PACKAGING/manifest/manifest-office.xml" \
  "$PACKAGING/package-scripts/preinstall" \
  "$PACKAGING/package-scripts/postinstall" \
  "$PACKAGING/tools/Check Mil Abbr Tools.command" \
  "$PACKAGING/tools/Activate Mil Abbr Tools.command" \
  "$PACKAGING/tools/Repair Mil Abbr Tools.command" \
  "$PACKAGING/tools/Repair Home Ribbon.command" \
  "$PACKAGING/tools/Uninstall Mil Abbr Tools.command" \
  "$PACKAGING/tools/repair-root.sh" \
  "$PACKAGING/tools/uninstall-root.sh"
do
  [ -f "$required" ] || { echo "ERROR: Missing $required"; exit 1; }
done

echo "[1/6] Verifying native runtimes..."
file "$PROJECT_DIR/bin/macos-amd64/milabbr-runtime"
file "$PROJECT_DIR/bin/macos-arm64/milabbr-runtime"

if [ "$(uname -m)" = "x86_64" ]; then
  "$PROJECT_DIR/bin/macos-amd64/milabbr-runtime" --version
elif [ "$(uname -m)" = "arm64" ]; then
  "$PROJECT_DIR/bin/macos-arm64/milabbr-runtime" --version
fi

echo "[2/6] Building current Mil Abbr web app..."
cd "$PROJECT_DIR"
npm run build
[ -f "$PROJECT_DIR/dist/index.html" ] || { echo "ERROR: dist/index.html missing."; exit 1; }

echo "[3/6] Preparing package payload..."
rm -rf "$WORK"
mkdir -p \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/web" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-amd64" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-arm64" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/manifest" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/tools" \
  "$PAYLOAD/Applications/Mil Abbr Tools" \
  "$SCRIPTS" \
  "$RELEASE"

cp -R "$PROJECT_DIR/dist/." "$PAYLOAD/Library/Application Support/MilAbbrTools/web/"
cp "$PROJECT_DIR/bin/macos-amd64/milabbr-runtime" "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-amd64/milabbr-runtime"
cp "$PROJECT_DIR/bin/macos-arm64/milabbr-runtime" "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-arm64/milabbr-runtime"
cp "$PACKAGING/manifest/manifest-office.xml" "$PAYLOAD/Library/Application Support/MilAbbrTools/manifest/manifest-office.xml"

cp "$PACKAGING/tools/repair-root.sh" "$PAYLOAD/Library/Application Support/MilAbbrTools/tools/repair-root.sh"
cp "$PACKAGING/tools/uninstall-root.sh" "$PAYLOAD/Library/Application Support/MilAbbrTools/tools/uninstall-root.sh"

for tool in \
  "Check Mil Abbr Tools.command" \
  "Activate Mil Abbr Tools.command" \
  "Repair Mil Abbr Tools.command" \
  "Repair Home Ribbon.command" \
  "Uninstall Mil Abbr Tools.command"
do
  cp "$PACKAGING/tools/$tool" "$PAYLOAD/Applications/Mil Abbr Tools/$tool"
done

cat > "$PAYLOAD/Applications/Mil Abbr Tools/README - macOS Local Edition.txt" <<'EOF'
MIL ABBR TOOLS — macOS LOCAL / OFFLINE EDITION

Mil Abbr Tools is installed locally and the runtime starts automatically in the background.

IMPORTANT macOS OFFICE BEHAVIOUR
--------------------------------
Microsoft Office for Mac treats a locally installed manifest as a Developer/Sideloaded add-in.
After a full Word or PowerPoint restart, the Home ribbon button may need to be activated again.

Use:
Home → Add-ins → Developer Add-ins → Mil Abbr Tools

You do NOT need to reinstall Mil Abbr Tools.

HELPERS
-------
Activate Mil Abbr Tools.command
    Opens Word or PowerPoint and shows the activation path.

Check Mil Abbr Tools.command
    Checks runtime, HTTPS trust, LaunchDaemon and Word/PPT manifests.

Repair Mil Abbr Tools.command
    Repairs runtime, TLS trust, LaunchDaemon and manifests.

Repair Home Ribbon.command
    Last-resort Office ribbon/cache repair.

Uninstall Mil Abbr Tools.command
    Removes Mil Abbr Tools from the Mac.

Normal conversion use remains local/offline after installation/database setup.
EOF

cp "$PACKAGING/package-scripts/preinstall" "$SCRIPTS/preinstall"
cp "$PACKAGING/package-scripts/postinstall" "$SCRIPTS/postinstall"

chmod 755 \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-amd64/milabbr-runtime" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/runtime/macos-arm64/milabbr-runtime" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/tools/repair-root.sh" \
  "$PAYLOAD/Library/Application Support/MilAbbrTools/tools/uninstall-root.sh" \
  "$PAYLOAD/Applications/Mil Abbr Tools/"*.command \
  "$SCRIPTS/preinstall" \
  "$SCRIPTS/postinstall"

find "$PAYLOAD/Library/Application Support/MilAbbrTools/web" -type d -exec chmod 755 {} \;
find "$PAYLOAD/Library/Application Support/MilAbbrTools/web" -type f -exec chmod 644 {} \;
chmod 644 "$PAYLOAD/Applications/Mil Abbr Tools/README - macOS Local Edition.txt"

echo "[4/6] Creating .pkg..."
PKGBUILD_ARGS=(
  --root "$PAYLOAD"
  --scripts "$SCRIPTS"
  --identifier "$PKG_ID"
  --version "$VERSION"
  --install-location /
)

if [ -n "$IDENTITY" ]; then
  PKGBUILD_ARGS+=(--sign "$IDENTITY")
  echo "Signing with: $IDENTITY"
else
  echo "Creating unsigned local-distribution package."
fi

rm -f "$OUTPUT"
pkgbuild "${PKGBUILD_ARGS[@]}" "$OUTPUT"

echo "[5/6] Verifying .pkg payload..."
pkgutil --payload-files "$OUTPUT" >/dev/null
pkgutil --check-signature "$OUTPUT" || true

echo "[6/6] Complete."
echo ""
echo "MAC INSTALLER READY:"
echo "  $OUTPUT"
echo ""
echo "Recommended test:"
echo "  1. Quit Word and PowerPoint"
echo "  2. Install this package"
echo "  3. Open Word and PowerPoint"
echo "  4. Restart the Mac"
echo "  5. Run /Applications/Mil Abbr Tools/Check Mil Abbr Tools.command"
echo ""

open -R "$OUTPUT" >/dev/null 2>&1 || true
