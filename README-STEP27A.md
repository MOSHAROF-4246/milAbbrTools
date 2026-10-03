# Step 27A — Fresh macOS Installer Foundation

This patch upgrades the Mac deployment from Runtime 25.0.0 to Runtime 26.4.0 and
adds a fresh, conservative `.pkg` build/repair lifecycle.

## Runtime 26.4.0

Compared with the old Mac 25.0.0 runtime, this runtime:

- validates that the localhost TLS leaf is signed by the CURRENT Mil Abbr CA;
- renews the leaf before expiry;
- rotates an aging CA;
- checks certificates every 6 hours;
- reloads a renewed TLS certificate without reboot;
- on macOS, verifies the exact CA in `/Library/Keychains/System.keychain`;
- when running as the root LaunchDaemon, automatically repairs lost/stale CA trust;
- reports TLS/CA remaining days and trust state from `/health`.

The Windows-only PowerPoint native bridge remains dormant on macOS.

## Safer normal install

Normal installation no longer deletes broad Word/PowerPoint cache folders.

The package installs the stable Mil Abbr manifest into the Word and PowerPoint
`wef` folders, but cache clearing is reserved for the explicit last-resort
`Repair Home Ribbon.command`.

## Installed tools

`/Applications/Mil Abbr Tools/` contains:

- Check Mil Abbr Tools.command
- Repair Mil Abbr Tools.command
- Repair Home Ribbon.command
- Uninstall Mil Abbr Tools.command

Normal Repair fixes runtime, CA trust, LaunchDaemon, and Word/PPT manifests
without clearing Office caches.

## Build

Merge this patch into `~/mil-abbr-tools`.

Then:

```bash
cd ~/mil-abbr-tools
chmod +x scripts/build-mac-pkg.command scripts/verify-mac-pkg.command
MILABBR_VERSION=1.1.0 ./scripts/build-mac-pkg.command
```

Expected installer:

```text
release/MilAbbrTools-1.1.0-mac.pkg
```

Verify:

```bash
MILABBR_VERSION=1.1.0 ./scripts/verify-mac-pkg.command
```

Expected:

```text
ALL MAC PACKAGE CHECKS PASSED
```

This package contains both Intel (`x86_64`) and Apple Silicon (`arm64`) runtimes.
At install time the postinstall script selects the correct binary.
