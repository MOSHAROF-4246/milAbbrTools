# GitHub Release Guide

Installer binaries should be uploaded to **GitHub Releases**, not committed into the source repository.

## Current packaged installers

### macOS

```text
MilAbbrTools-1.1.0-mac.pkg
```

### Windows x64

```text
MilAbbrTools-Setup-1.0.0-x64.exe
```

### Windows ARM64

```text
MilAbbrTools-Setup-1.0.0-ARM64.exe
```

Windows checksum file:

```text
SHA256SUMS.txt
```

## Important version rule

The macOS and Windows installers currently have different package versions.

Do not rename a binary only to make the filenames look consistent. The public filename should reflect the actual packaged build.

## Recommended GitHub Web workflow

1. Open the repository on github.com.
2. Open **Releases**.
3. Choose **Draft a new release**.
4. Create a tag that clearly identifies the platform/version or the development release.
5. Add a release title and release notes.
6. Upload the installer assets.
7. Upload `SHA256SUMS.txt` for Windows releases.
8. Mark as a pre-release if the build is still being tested.
9. Publish only after installation has been verified on the target platform.

## Suggested release split

Until the platform versions are aligned, use separate releases:

```text
macOS v1.1.0
Windows v1.0.0
```

This avoids misleading users about the version contained inside each installer.

## macOS assets

Upload:

```text
MilAbbrTools-1.1.0-mac.pkg
```

## Windows assets

Upload:

```text
MilAbbrTools-Setup-1.0.0-x64.exe
MilAbbrTools-Setup-1.0.0-ARM64.exe
SHA256SUMS.txt
RELEASE-NOTES-1.0.0.txt
```

## Before publishing

Test:

- clean install
- Word loading
- PowerPoint loading
- local runtime startup
- Full → Abbreviation
- Abbreviation → Full Form
- formatting preservation
- restart persistence
- offline operation after initial setup
