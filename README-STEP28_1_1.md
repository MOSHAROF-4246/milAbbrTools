# Step 28.1.1 — Build Fix

Fixes TypeScript TS6133 by removing the obsolete `reviewCategory` /
`reviewRequiredCount` variables from `src/AdminApp.tsx`.

No database logic, categorization rules, UI behavior, or MBBL data is changed.

Merge:

```bash
cd ~/mil-abbr-tools
unzip -o ~/Downloads/mil-abbr-step28_1_1-build-fix.zip
npm run build
```
