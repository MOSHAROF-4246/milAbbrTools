import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const DEFAULT_SOURCE =
  '/Volumes/ADATA SE880/Mil Abbr Tools/MilAbbrTools/src/taskpane/abbr-db.js'

const sourceFile = process.argv[2] || DEFAULT_SOURCE
const outDir = path.resolve(process.cwd(), 'database-migration')

function fail(message) {
  console.error(`\nERROR: ${message}\n`)
  process.exit(1)
}

function normalizeText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function key(value) {
  return normalizeText(value).toLocaleLowerCase()
}

function toStringArray(value) {
  if (Array.isArray(value)) {
    return value
      .flat(Infinity)
      .map(normalizeText)
      .filter(Boolean)
  }

  if (value === undefined || value === null || value === '') {
    return []
  }

  return [normalizeText(value)].filter(Boolean)
}

/**
 * Finds the first real array literal in the source and returns the matching
 * outer [...] block while respecting strings and comments.
 */
function extractFirstArrayLiteral(source) {
  let start = -1
  let quote = null
  let escaped = false
  let lineComment = false
  let blockComment = false

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]

    if (lineComment) {
      if (ch === '\n') lineComment = false
      continue
    }

    if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false
        i += 1
      }
      continue
    }

    if (quote) {
      if (escaped) {
        escaped = false
        continue
      }

      if (ch === '\\') {
        escaped = true
        continue
      }

      if (ch === quote) quote = null
      continue
    }

    if (ch === '/' && next === '/') {
      lineComment = true
      i += 1
      continue
    }

    if (ch === '/' && next === '*') {
      blockComment = true
      i += 1
      continue
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      continue
    }

    if (ch === '[') {
      start = i
      break
    }
  }

  if (start < 0) {
    throw new Error('No array literal was found in the legacy JavaScript file.')
  }

  let depth = 0
  quote = null
  escaped = false
  lineComment = false
  blockComment = false

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]

    if (lineComment) {
      if (ch === '\n') lineComment = false
      continue
    }

    if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false
        i += 1
      }
      continue
    }

    if (quote) {
      if (escaped) {
        escaped = false
        continue
      }

      if (ch === '\\') {
        escaped = true
        continue
      }

      if (ch === quote) quote = null
      continue
    }

    if (ch === '/' && next === '/') {
      lineComment = true
      i += 1
      continue
    }

    if (ch === '/' && next === '*') {
      blockComment = true
      i += 1
      continue
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      continue
    }

    if (ch === '[') depth += 1

    if (ch === ']') {
      depth -= 1

      if (depth === 0) {
        return source.slice(start, i + 1)
      }
    }
  }

  throw new Error('The legacy database array appears to be incomplete.')
}

function evaluateArrayLiteral(literal) {
  const sandbox = Object.create(null)

  const result = vm.runInNewContext(
    `(${literal})`,
    sandbox,
    {
      timeout: 3000,
      filename: 'abbr-db.js',
      displayErrors: true,
    },
  )

  if (!Array.isArray(result)) {
    throw new Error('The extracted JavaScript value is not an array.')
  }

  return result
}

function writeJson(name, value) {
  fs.writeFileSync(
    path.join(outDir, name),
    JSON.stringify(value, null, 2),
    'utf8',
  )
}

if (!fs.existsSync(sourceFile)) {
  fail(
    `Legacy database file was not found:\n${sourceFile}\n\n` +
    'Pass the correct file path as the first argument.',
  )
}

console.log('\nMil Abbr Legacy Database Audit')
console.log('--------------------------------')
console.log(`Source: ${sourceFile}`)

const source = fs.readFileSync(sourceFile, 'utf8').replace(/^\uFEFF/, '')

let raw
try {
  const literal = extractFirstArrayLiteral(source)
  raw = evaluateArrayLiteral(literal)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}

fs.mkdirSync(outDir, { recursive: true })

const normalized = []
const invalid = []

for (let index = 0; index < raw.length; index += 1) {
  const record = raw[index]

  if (!record || typeof record !== 'object') {
    invalid.push({
      legacyIndex: index,
      reason: 'Record is not an object.',
      value: record,
    })
    continue
  }

  const full = normalizeText(record.full)
  const abbr = normalizeText(record.abbr)
  const terms = toStringArray(record.terms)

  if (!full || !abbr) {
    invalid.push({
      legacyIndex: index,
      reason: 'Missing full or abbr.',
      value: record,
    })
    continue
  }

  normalized.push({
    legacyIndex: index,
    full,
    abbr,
    terms,
  })
}

// Exact pair duplicates.
const pairGroups = new Map()
for (const row of normalized) {
  const pairKey = `${key(row.full)}\u0000${key(row.abbr)}`
  const list = pairGroups.get(pairKey) ?? []
  list.push(row)
  pairGroups.set(pairKey, list)
}

const exactDuplicateGroups = Array.from(pairGroups.values())
  .filter((rows) => rows.length > 1)
  .map((rows) => ({
    full: rows[0].full,
    abbr: rows[0].abbr,
    count: rows.length,
    legacyIndexes: rows.map((row) => row.legacyIndex),
    terms: Array.from(new Set(rows.flatMap((row) => row.terms))),
  }))

// Same full form -> multiple abbreviations.
const fullGroups = new Map()
for (const row of normalized) {
  const fullKey = key(row.full)
  const group = fullGroups.get(fullKey) ?? {
    full: row.full,
    abbreviations: new Map(),
  }

  const abbrKey = key(row.abbr)
  if (!group.abbreviations.has(abbrKey)) {
    group.abbreviations.set(abbrKey, row.abbr)
  }

  fullGroups.set(fullKey, group)
}

const oneFullMultipleAbbr = Array.from(fullGroups.values())
  .filter((group) => group.abbreviations.size > 1)
  .map((group) => ({
    full: group.full,
    abbreviations: Array.from(group.abbreviations.values()),
  }))

// Same abbreviation -> multiple full forms.
const abbrGroups = new Map()
for (const row of normalized) {
  const abbrKey = key(row.abbr)
  const group = abbrGroups.get(abbrKey) ?? {
    abbr: row.abbr,
    fullForms: new Map(),
  }

  const fullKey = key(row.full)
  if (!group.fullForms.has(fullKey)) {
    group.fullForms.set(fullKey, row.full)
  }

  abbrGroups.set(abbrKey, group)
}

const oneAbbrMultipleFull = Array.from(abbrGroups.values())
  .filter((group) => group.fullForms.size > 1)
  .map((group) => ({
    abbr: group.abbr,
    fullForms: Array.from(group.fullForms.values()),
  }))

// Terms analysis. We preserve them exactly for now instead of assuming they are
// aliases or categories.
const termCounts = new Map()
for (const row of normalized) {
  for (const term of row.terms) {
    const termKey = key(term)
    const existing = termCounts.get(termKey) ?? {
      term,
      count: 0,
    }

    existing.count += 1
    termCounts.set(termKey, existing)
  }
}

const termsByFrequency = Array.from(termCounts.values()).sort(
  (a, b) => b.count - a.count || a.term.localeCompare(b.term),
)

const uniquePairCount = pairGroups.size

const summary = {
  sourceFile,
  rawRecordCount: raw.length,
  validRecordCount: normalized.length,
  invalidRecordCount: invalid.length,
  uniqueFullAbbrPairs: uniquePairCount,
  exactDuplicatePairGroups: exactDuplicateGroups.length,
  duplicateRowsBeyondFirst:
    normalized.length - uniquePairCount,
  fullFormsWithMultipleAbbreviations: oneFullMultipleAbbr.length,
  abbreviationsWithMultipleFullForms: oneAbbrMultipleFull.length,
  recordsWithTerms: normalized.filter((row) => row.terms.length > 0).length,
  uniqueTerms: termsByFrequency.length,
  topTerms: termsByFrequency.slice(0, 50),
  generatedAt: new Date().toISOString(),
}

writeJson('01-summary.json', summary)
writeJson('02-legacy-normalized.json', normalized)
writeJson('03-invalid-records.json', invalid)
writeJson('04-exact-duplicates.json', exactDuplicateGroups)
writeJson('05-one-full-multiple-abbr.json', oneFullMultipleAbbr)
writeJson('06-one-abbr-multiple-full.json', oneAbbrMultipleFull)
writeJson('07-terms-frequency.json', termsByFrequency)

const summaryText = `Mil Abbr Legacy Database Audit
================================

Source:
${sourceFile}

Raw records:                         ${summary.rawRecordCount}
Valid records:                       ${summary.validRecordCount}
Invalid records:                     ${summary.invalidRecordCount}
Unique full/abbr pairs:              ${summary.uniqueFullAbbrPairs}
Exact duplicate pair groups:         ${summary.exactDuplicatePairGroups}
Duplicate rows beyond first:         ${summary.duplicateRowsBeyondFirst}
Full forms with multiple abbrs:      ${summary.fullFormsWithMultipleAbbreviations}
Abbrs with multiple full forms:      ${summary.abbreviationsWithMultipleFullForms}
Records containing terms:            ${summary.recordsWithTerms}
Unique terms:                         ${summary.uniqueTerms}

Generated files:
01-summary.json
02-legacy-normalized.json
03-invalid-records.json
04-exact-duplicates.json
05-one-full-multiple-abbr.json
06-one-abbr-multiple-full.json
07-terms-frequency.json

IMPORTANT
---------
No Supabase data has been changed.

This is an AUDIT-ONLY step. We preserve legacy "terms" without guessing whether
they should become aliases, categories, search keywords, or another field.

Next:
Review 01-summary.json and the first entries of 07-terms-frequency.json.
Then we will generate the final migration mapping and batch importer.
`

fs.writeFileSync(
  path.join(outDir, 'AUDIT-SUMMARY.txt'),
  summaryText,
  'utf8',
)

console.log('\nAudit complete.\n')
console.log(summaryText)
