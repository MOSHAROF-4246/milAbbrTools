# Step 28 — Admin Panel Upgrade

This patch implements the three pending admin improvements without changing any
MBBL Full Form / Abbreviation mapping.

## 1. Automatic categorization

Adds deterministic rule-based categorization with these safety rules:

- only category metadata is changed;
- existing manual categories are preserved;
- uncategorised records and previous auto-categories can be re-evaluated;
- low-confidence records go to `Other / Review Required`;
- new records show a category suggestion in the editor;
- manual selection always wins.

The Dictionary shows whether a category is `Manual` or `Auto`, including auto
confidence.

## 2. A-Z and recent sorting

Dictionary default is:

`Full Form A–Z`

Other server-side sort choices:

- Full Form Z–A
- Abbreviation A–Z
- Abbreviation Z–A
- Recently updated
- Oldest updated

The database query itself is ordered in Supabase before rows are returned.

## 3. Downloadable database release history

Future releases archive a complete JSON snapshot in `database_releases`.

For archived releases the Admin Panel provides:

- JSON download
- CSV download

Important: old release rows created before Step 28 do not contain historical
snapshots. The UI labels them `Legacy release — exact snapshot was not archived`
instead of reconstructing fake history.

## Install / Merge

From the project root:

```bash
cd ~/mil-abbr-tools
unzip -o ~/Downloads/mil-abbr-step28-admin-panel-upgrade.zip
```

### Supabase migration

Before starting the new Admin Panel, open:

`Supabase Dashboard → SQL Editor`

Run the complete file:

```text
supabase/step28-admin-panel-upgrade.sql
```

Do not press `Auto Categorize All` until this SQL finishes successfully.

### Build test

```bash
npm run build
```

Then run the local runtime / package as usual and open:

```text
https://localhost:34781/admin.html
```

## First Admin Test

1. Sign in.
2. Dictionary should default to `Full Form A–Z`.
3. Open Categories.
4. Check the new automatic-categorization summary.
5. Press `Auto Categorize All`.
6. Confirm that existing manual category rows remain `Manual`.
7. Filter `Other / Review Required` and review uncertain records.
8. Publish a new database release.
9. In Releases, download that new version as JSON and CSV.

## Existing release history

Exact old snapshots cannot be recovered if they were never archived. Step 28
therefore starts reliable downloadable version history from the first release
published after this migration.
