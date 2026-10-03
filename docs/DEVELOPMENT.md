# Development Guide

## Requirements

- Node.js
- npm
- TypeScript
- Microsoft Office
- Go, when rebuilding the local runtime
- Supabase project access only when working on admin/backend features

## Install dependencies

```bash
npm install
```

## Development server

```bash
npm run dev
```

## Production build

```bash
npm run build
```

The production output is generated in:

```text
dist/
```

## Lint

```bash
npm run lint
```

## Main source areas

```text
src/App.tsx                 Main task pane UI
src/officeBridge.ts         Word / PowerPoint Office.js integration
src/conversionEngine.ts     Conversion logic
src/milAbbrData.ts          Dictionary/data integration
src/AdminApp.tsx            Admin application
src/adminData.ts            Admin/Supabase data functions
runtime-src/                Local runtime source
manifest/                   Office add-in manifests
scripts/                    Packaging / installer / maintenance scripts
```

## Build notes

The Vite build can emit a warning about `__dirname` in `vite.config.ts` and a chunk-size warning for the Supabase bundle. These warnings do not necessarily indicate a failed build.

A successful build ends with a `built in ...` message and no TypeScript errors.

## Local deployment on macOS

The packaged local runtime serves built web assets from:

```text
/Library/Application Support/MilAbbrTools/web/
```

For an already-configured development machine, the current build can be copied with:

```bash
sudo rsync -a --delete \
  dist/ \
  "/Library/Application Support/MilAbbrTools/web/"
```

Use this only on a development/test machine where Mil Abbr Tools is already installed.

## Environment configuration

Create your own local environment file from `.env.example`.

Never commit real secrets.

## Office add-in manifests

Manifests live under:

```text
manifest/
```

Changes to URLs, permissions, ribbon configuration, or commands should be tested in both Word and PowerPoint before release.
