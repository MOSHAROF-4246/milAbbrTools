# Step 28.1 — Smart Categorization Preview

This patch is designed for the current situation where the first Step 28
`Auto Categorize All` run already categorized the live database.

That is safe: those rows are marked `category_source = auto`, so Step 28.1 can
preview and re-evaluate them without touching manually curated categories.

## What changes

### Preview before write

Categories now has two actions:

- `Preview changes` — reads all eligible rows and writes nothing.
- `Apply categories` — enabled only after a preview exists.

The preview shows:

- eligible auto/uncategorised records;
- manual records that will be preserved;
- predicted `Other / Review Required`;
- predicted confidence below 70%;
- complete predicted category distribution.

### Better categorization rules

The rule set now recognises substantially more:

- air / aviation / airborne / airspace terms;
- naval / coast guard / maritime terms;
- artillery / battery / mortar / gunnery terms;
- signals, radio, frequency, radar, network and communication terms;
- engineer / construction / bridging / demolition terms;
- weapon / ammunition / missile / bomb / armament terms;
- logistics / supply / stores / transport / depot terms;
- equipment / maintenance / workshop / vehicle terms;
- training / school / institute / course / exercise terms;
- documents / reports / annex / appendix / amendment terms;
- command, formation, personnel, administration and operations terms;
- exact country names and geography terms.

Standard MBBL writing abbreviations that do not belong to a more specific
subject are placed in `General Military Terms` with 72% confidence instead of
being incorrectly treated as broken data.

### Review queue

Dictionary now has special filters:

- `Needs review (<70%)`
- `Auto-categorized`
- `Manual categories`
- `Uncategorised`

The review queue includes:

- uncategorised rows;
- `Other / Review Required`;
- auto categories below 70% confidence.

## Install

Merge into the current Step 28 project:

```bash
cd ~/mil-abbr-tools
unzip -o ~/Downloads/mil-abbr-step28_1-smart-categorization-preview.zip
```

Then run this SQL in:

`Supabase Dashboard → SQL Editor`

```text
supabase/step28_1-smart-categorization-preview.sql
```

The final verification statement runs a PREVIEW ONLY. It does not change data.

Build:

```bash
npm run build
```

Update the locally installed web app:

```bash
sudo rsync -a --delete \
  ~/mil-abbr-tools/dist/ \
  "/Library/Application Support/MilAbbrTools/web/"
```

Hard refresh Admin:

```text
Command + Shift + R
```

## First test

Go to:

`Categories → Preview changes`

Do not click `Apply categories` yet.

Inspect the preview distribution first. If it looks sensible, then apply.
