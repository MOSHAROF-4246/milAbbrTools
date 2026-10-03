# Install Mil Abbr Tools on macOS

## Recommended method

Download the current macOS `.pkg` installer from the GitHub **Releases** page.

Current packaged installer:

```text
MilAbbrTools-1.1.0-mac.pkg
```

## Installation

1. Download the `.pkg` file.
2. Open it in Finder.
3. Follow the macOS installer steps.
4. Complete any first-time trust/setup prompts required by the local runtime.
5. Start Microsoft Word or PowerPoint.
6. Open Mil Abbr Tools from the Office add-in/ribbon interface.

## Local runtime

The macOS installer installs the local runtime under:

```text
/Library/Application Support/MilAbbrTools/
```

The runtime serves the local Office add-in over HTTPS.

A healthy installation should expose the local runtime health endpoint on port `34781`.

## Verify the runtime

Advanced users can check:

```bash
"/Library/Application Support/MilAbbrTools/milabbr-runtime" --version
```

and:

```bash
curl -s https://localhost:34781/health
```

## Offline use

After the initial setup, normal Mil Abbr conversion is designed to work locally without internet access.

Admin/database functions that use the remote backend may still require connectivity.

## Troubleshooting

If the add-in does not load:

1. Quit and reopen Word/PowerPoint.
2. Confirm the local runtime is running.
3. Run the project repair workflow if supplied with the release.
4. Restart macOS after installation if required.
5. See the project troubleshooting documentation or GitHub Issues.
