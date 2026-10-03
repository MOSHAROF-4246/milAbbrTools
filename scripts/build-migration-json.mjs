import fs from 'node:fs'
import path from 'node:path'

const input =
  process.argv[2] ||
  path.resolve(
    process.cwd(),
    'database-migration/02-legacy-normalized.json',
  )

const output =
  process.argv[3] ||
  path.resolve(
    process.cwd(),
    'database-migration/08-migration-ready.json',
  )

function clean(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function key(value) {
  return clean(value).toLocaleLowerCase()
}

if (!fs.existsSync(input)) {
  console.error(`Input file not found:\n${input}`)
  process.exit(1)
}

const source = JSON.parse(fs.readFileSync(input, 'utf8'))

if (!Array.isArray(source)) {
  console.error('Expected 02-legacy-normalized.json to contain an array.')
  process.exit(1)
}

const grouped = new Map()

for (const row of source) {
  const full = clean(row.full)
  const abbr = clean(row.abbr)

  if (!full || !abbr) continue

  const pairKey = `${key(full)}\u0000${key(abbr)}`
  const existing = grouped.get(pairKey) ?? {
    full_form: full,
    abbreviation: abbr,
    search_terms: new Map(),
    legacy_indexes: [],
    source_count: 0,
    active: true,
  }

  for (const term of Array.isArray(row.terms) ? row.terms : []) {
    const cleaned = clean(term)
    if (!cleaned) continue

    const termKey = key(cleaned)

    if (!existing.search_terms.has(termKey)) {
      existing.search_terms.set(termKey, cleaned)
    }
  }

  existing.legacy_indexes.push(row.legacyIndex)
  existing.source_count += 1

  grouped.set(pairKey, existing)
}

const records = Array.from(grouped.values())
  .map((row) => ({
    full_form: row.full_form,
    abbreviation: row.abbreviation,

    // We preserve legacy `terms` as search_terms.
    // We do NOT treat them as conversion aliases.
    search_terms: Array.from(row.search_terms.values()),

    aliases: [],
    category: null,
    notes: null,
    priority: 0,
    active: true,

    migration_meta: {
      legacy_indexes: row.legacy_indexes,
      source_count: row.source_count,
    },
  }))
  .sort((a, b) =>
    a.full_form.localeCompare(b.full_form) ||
    a.abbreviation.localeCompare(b.abbreviation),
  )

const duplicateGroups = records.filter(
  (record) => record.migration_meta.source_count > 1,
)

const packageData = {
  format: 'mil-abbr-migration-v1',
  generated_at: new Date().toISOString(),
  source_file: input,
  source_valid_records: source.length,
  unique_records: records.length,
  duplicate_groups_merged: duplicateGroups.length,
  records,
}

fs.writeFileSync(
  output,
  JSON.stringify(packageData, null, 2),
  'utf8',
)

console.log('\nMil Abbr Migration Package Created')
console.log('-----------------------------------')
console.log(`Source valid rows:      ${source.length}`)
console.log(`Migration rows:         ${records.length}`)
console.log(`Duplicate groups merged:${duplicateGroups.length}`)
console.log(`Output: ${output}\n`)
