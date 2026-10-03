# Step 27B — macOS Local / Offline Edition

Decision: keep the current local/offline `.pkg` architecture.

On macOS, the Office manifest remains a Developer/Sideloaded add-in. Unlike the
Windows Trusted Shared Folder flow, a full Office restart can require the user
to activate Mil Abbr Tools again from the Office Add-ins menu.

This patch does not use unsupported Office cache/acquisition hacks.

## Added helper

The package now installs:

```text
/Applications/Mil Abbr Tools/Activate Mil Abbr Tools.command
```

It checks the runtime and Word/PowerPoint manifests, opens Word or PowerPoint,
and shows the one-time/repeat activation path:

```text
Home → Add-ins → Developer Add-ins → Mil Abbr Tools
```

## Status tool

`Check Mil Abbr Tools.command` now reports:

- runtime version
- HTTPS/certificate trust
- LaunchDaemon state
- Word manifest state
- PowerPoint manifest state
- local sideload/developer acquisition mode

## Build

Merge into the Step 27A project, then:

```bash
cd ~/mil-abbr-tools
chmod +x packaging/mac/tools/*.command scripts/*.command

MILABBR_VERSION=1.1.0 ./scripts/build-mac-pkg.command
MILABBR_VERSION=1.1.0 ./scripts/verify-mac-pkg.command
```

Expected:

```text
ALL MAC PACKAGE CHECKS PASSED
```
