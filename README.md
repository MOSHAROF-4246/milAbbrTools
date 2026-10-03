# Mil Abbr Tools

**Mil Abbr Tools** is an offline-first Microsoft Word and PowerPoint add-in for converting military terminology between **Full Form** and **Abbreviation** while preserving document formatting as much as possible.

The project is designed for day-to-day use without an internet connection after the initial setup.

## Highlights

- Full Form → Abbreviation conversion
- Abbreviation → Full Form conversion
- Microsoft Word support
- Microsoft PowerPoint support
- Formatting-aware replacement
- Works with selected text, tables, and PowerPoint shapes
- Search, recent items, categories, and favourites
- Insert and Copy actions
- Conversion progress and result counts
- Local runtime for offline operation
- Admin panel for dictionary management and release snapshots
- Supabase-backed admin authentication and database management
- macOS and Windows packaging workflows

## Platform Status

| Platform | Status | Current installer |
| --- | --- | --- |
| macOS | Supported | `MilAbbrTools-1.1.0-mac.pkg` |
| Windows x64 | Supported | `MilAbbrTools-Setup-1.0.0-x64.exe` |
| Windows ARM64 | Supported build available | `MilAbbrTools-Setup-1.0.0-ARM64.exe` |

> Release installers are distributed from the GitHub **Releases** page and are intentionally not stored in the normal source tree.

## How It Works

Mil Abbr Tools uses a local runtime to serve the Office add-in on the user's computer. Internet access may be used during first-time setup, but normal conversion is designed to run locally afterwards.

Main technologies:

- React
- TypeScript
- Vite
- Microsoft Office.js
- Fluent UI
- Go local runtime
- Supabase for admin authentication and database administration

## Repository Structure

```text
.
├── src/                 # React / TypeScript add-in and admin UI
├── public/              # Static assets
├── manifest/            # Microsoft Office add-in manifests
├── runtime-src/         # Local Go runtime source
├── packaging/           # macOS / Windows packaging resources
├── scripts/             # Build, install, repair and packaging scripts
├── supabase/            # Database/admin SQL migrations
├── database-migration/  # Database migration/audit data
├── docs/                # Installation and developer documentation
├── admin.html
├── commands.html
├── index.html
├── package.json
└── vite.config.ts
```

## Installation

For end users, use the installers from GitHub Releases.

- macOS: see [`docs/INSTALL-MAC.md`](docs/INSTALL-MAC.md)
- Windows: see [`docs/INSTALL-WINDOWS.md`](docs/INSTALL-WINDOWS.md)

Do **not** download the source ZIP if you only want to install and use Mil Abbr Tools.

## Development

See [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

Quick start:

```bash
npm install
npm run build
```

The production build is written to `dist/`.

## Admin / Supabase

The admin panel is separate from normal end-user usage. Supabase is used for admin authentication, dictionary administration, review workflows, and database release snapshots.

See [`docs/ADMIN-SUPABASE.md`](docs/ADMIN-SUPABASE.md).

Secrets and local environment files must never be committed to the repository.

## Offline Design

Normal conversion is intended to work without internet access after installation because the Office add-in content is served from a local runtime.

Cloud connectivity is only required for features that explicitly depend on the remote admin/database backend.

## Security

Please read [`SECURITY.md`](SECURITY.md) before publishing, deploying, or modifying environment configuration.

Never commit:

- `.env` or `.env.*`
- private keys or certificates
- service-role secrets
- local CA private material
- passwords or tokens
- production installer binaries inside the source tree

## Releases

Binary installers belong on the GitHub **Releases** page, not in normal source commits.

See [`docs/RELEASING.md`](docs/RELEASING.md).

## Version Notes

The macOS and Windows installer versions currently differ because they were packaged at different development checkpoints.

Do not rename an installer to a version that does not match the build inside it.

## Developer

**Md. Mosharof Hossain**

Mil Abbr Tools is an independently developed productivity project.

## Copyright

Copyright © Md. Mosharof Hossain. All rights reserved unless otherwise stated in a separate license file.
