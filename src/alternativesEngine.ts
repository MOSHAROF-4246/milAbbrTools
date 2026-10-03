import type { MilAbbrEntry } from './milAbbrData'

export type AlternativeMode = 'fullToAbbr' | 'abbrToFull'
export type AlternativeIndex = Map<string, MilAbbrEntry[]>

function normalize(value: string) {
  return value.trim().toLocaleLowerCase()
}

function targetKey(entry: MilAbbrEntry, mode: AlternativeMode) {
  return normalize(mode === 'fullToAbbr' ? entry.abbr : entry.full)
}

/**
 * Build the complete alternatives lookup ONCE.
 *
 * Step 18.1 searched all ~2,222 database rows again for every rendered result.
 * With a large result list that became O(n²) work and could freeze the Office
 * task pane. This index turns each row lookup into a fast Map lookup.
 */
export function buildAlternativeIndex(
  entries: MilAbbrEntry[],
  mode: AlternativeMode,
): AlternativeIndex {
  const buckets = new Map<string, MilAbbrEntry[]>()

  const add = (source: string, entry: MilAbbrEntry) => {
    const sourceKey = normalize(source)
    if (!sourceKey) return

    const current = buckets.get(sourceKey)
    if (current) {
      current.push(entry)
    } else {
      buckets.set(sourceKey, [entry])
    }
  }

  for (const entry of entries) {
    if (mode === 'fullToAbbr') {
      add(entry.full, entry)

      for (const alias of entry.aliases) {
        add(alias, entry)
      }
    } else {
      add(entry.abbr, entry)
    }
  }

  const finalIndex: AlternativeIndex = new Map()

  for (const [sourceKey, bucket] of buckets) {
    const byTarget = new Map<string, MilAbbrEntry>()

    for (const entry of bucket) {
      const key = targetKey(entry, mode)
      const existing = byTarget.get(key)

      if (
        !existing ||
        entry.priority > existing.priority ||
        (entry.priority === existing.priority && entry.id < existing.id)
      ) {
        byTarget.set(key, entry)
      }
    }

    const sorted = Array.from(byTarget.values()).sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority
      }

      const aTarget = mode === 'fullToAbbr' ? a.abbr : a.full
      const bTarget = mode === 'fullToAbbr' ? b.abbr : b.full

      return aTarget.localeCompare(bTarget)
    })

    finalIndex.set(sourceKey, sorted)
  }

  return finalIndex
}

export function getAlternativeEntries(
  source: string,
  index: AlternativeIndex,
): MilAbbrEntry[] {
  const key = normalize(source)
  if (!key) return []

  return index.get(key) ?? []
}

/**
 * Convenience helper retained for any code that needs a one-off lookup.
 * Prefer buildAlternativeIndex() + getAlternativeEntries() inside React UI.
 */
export function findAlternativeEntries(
  selectedText: string,
  entries: MilAbbrEntry[],
  mode: AlternativeMode,
): MilAbbrEntry[] {
  return getAlternativeEntries(
    selectedText,
    buildAlternativeIndex(entries, mode),
  )
}
