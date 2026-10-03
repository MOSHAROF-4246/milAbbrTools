# Install Mil Abbr Tools on Windows

## Choose the correct installer

For most Intel/AMD Windows PCs, use:

```text
MilAbbrTools-Setup-1.0.0-x64.exe
```

For Windows on ARM devices, use:

```text
MilAbbrTools-Setup-1.0.0-ARM64.exe
```

Do not use the ARM64 installer on a normal Intel/AMD PC.

## Installation

1. Download the correct installer from GitHub **Releases**.
2. Close Word and PowerPoint.
3. Run the installer.
4. Complete any first-time trust/certificate/setup prompts.
5. Restart Word or PowerPoint.
6. Open Mil Abbr Tools from the Office interface.

## Offline use

The Windows build installs a local runtime so the add-in can operate without an internet connection after initial setup.

## Architecture check

If you are unsure:

- **x64** is the normal choice for most Windows 10/11 PCs.
- **ARM64** is for ARM-based Windows devices.

## Verify downloads

A `SHA256SUMS.txt` file is provided with the Windows release. Advanced users can verify the installer checksum before running it.

PowerShell example:

```powershell
Get-FileHash .\MilAbbrTools-Setup-1.0.0-x64.exe -Algorithm SHA256
```

Compare the result with the matching value in `SHA256SUMS.txt`.

## Troubleshooting

If Word or PowerPoint shows a blank task pane or cannot reach the add-in:

1. Close all Office applications.
2. Reopen Office after installation.
3. Confirm the local runtime is running.
4. Check that the local HTTPS endpoint is trusted.
5. Restart Windows if the installer requests it.
6. Use the supplied repair workflow when available.
