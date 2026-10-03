# Step 28.2 — Review Center + Conflict Detector + Bulk Actions

This upgrade turns the Admin Panel into a safer database quality console.

## New Review Center

A new sidebar section:

`Review Center`

It includes database-quality metrics and filters for:

- Needs review
- Unreviewed auto-categorized records
- Exact duplicate Full Form + abbreviation pairs
- Same Full Form with different abbreviations
- Same abbreviation with different Full Forms
- Alias / search-term conflicts
- Inactive records

Detection does not delete or rewrite anything.

## Manual review tracking

Two metadata fields are added:

- `reviewed_at`
- `reviewed_by`

`Mark reviewed` keeps the current category but changes its category source to
`Manual`, so future Auto Categorize runs preserve the reviewed decision.

Manually editing a record or bulk-applying a category also marks it reviewed.

## Bulk actions

Select one or more Review Center rows and use:

- Apply category
- Mark reviewed
- Activate
- Deactivate
- Export selected

Bulk category/review actions never modify the MBBL Full Form or Abbreviation.

## Duplicate / conflict detector

The frontend detects:

- Exact duplicate groups
- Full-form conflict groups
- Abbreviation conflict groups
- Alias/search-term conflict groups

No automatic deletion is performed because repeated abbreviations can be valid
in military terminology.

## Release safety

When publishing a release, the panel warns if it detects:

- uncategorised records;
- review-queue records;
- exact duplicate groups.

Publishing is still possible after explicit confirmation.

## Install

Merge the patch:

```bash
cd ~/mil-abbr-tools
unzip -o ~/Downloads/mil-abbr-step28_2-review-center.zip
```

Run the SQL migration first:

```text
Supabase Dashboard → SQL Editor
supabase/step28_2-review-center.sql
```

Then build:

```bash
npm run build
```

Update the currently installed local runtime web files:

```bash
sudo rsync -a --delete \
  ~/mil-abbr-tools/dist/ \
  "/Library/Application Support/MilAbbrTools/web/"
```

Hard refresh Admin:

```text
Command + Shift + R
```

## Recommended first test

1. Open Review Center.
2. Check exact-duplicate, Full-form conflict and abbreviation-conflict counts.
3. Do NOT bulk-edit the whole database immediately.
4. Open `Exact duplicates` and inspect a few groups.
5. Select 1–3 known-good records and test `Mark reviewed`.
6. Confirm their badge becomes Manual / Reviewed.
7. Run Categories → Preview changes again and verify those manually reviewed rows are preserved.
