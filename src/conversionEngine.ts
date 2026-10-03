import type { MilAbbrEntry } from './milAbbrData'

export type ConversionMode = 'fullToAbbr' | 'abbrToFull'

export type ConversionRule = {
  source: string
  target: string
  entryId: number
  priority: number
}

export type ConversionMatch = {
  source: string
  matchedText: string
  target: string
  entryId: number
  start: number
  end: number
}

export type ConversionResult = {
  text: string
  count: number
  entryIds: number[]
  matches: ConversionMatch[]
  matchedRules: ConversionRule[]
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase()
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Builds one deterministic source -> target rule set.
 *
 * Longest phrases are kept first so:
 *   "Bangladesh Army" is considered before "Army".
 *
 * Legacy aliases are real selected-text conversion variants.
 */
export function buildConversionRules(
  entries: MilAbbrEntry[],
  mode: ConversionMode,
): ConversionRule[] {
  const bySource = new Map<string, ConversionRule>()

  const addRule = (
    source: string,
    target: string,
    entryId: number,
    priority: number,
  ) => {
    const cleanSource = source.trim()
    const cleanTarget = target.trim()
    if (!cleanSource || !cleanTarget) return

    const key = normalize(cleanSource)
    const existing = bySource.get(key)

    const next: ConversionRule = {
      source: cleanSource,
      target: cleanTarget,
      entryId,
      priority,
    }

    if (
      !existing ||
      next.priority > existing.priority ||
      (
        next.priority === existing.priority &&
        next.source.length > existing.source.length
      )
    ) {
      bySource.set(key, next)
    }
  }

  for (const entry of entries) {
    if (mode === 'fullToAbbr') {
      addRule(entry.full, entry.abbr, entry.id, entry.priority)

      for (const alias of entry.aliases) {
        addRule(alias, entry.abbr, entry.id, entry.priority)
      }
    } else {
      addRule(entry.abbr, entry.full, entry.id, entry.priority)
    }
  }

  return Array.from(bySource.values()).sort((a, b) => {
    if (b.source.length !== a.source.length) {
      return b.source.length - a.source.length
    }

    if (b.priority !== a.priority) {
      return b.priority - a.priority
    }

    return a.source.localeCompare(b.source)
  })
}

/**
 * Converts and analyses a complete text block in one pass.
 *
 * The returned matchedRules array contains ONLY rules that actually occur in
 * the selection. The Word bridge uses that list, so a large database does not
 * cause thousands of unnecessary Word API searches.
 */
export function convertTextByRules(
  text: string,
  rules: ConversionRule[],
): ConversionResult {
  if (!text || !rules.length) {
    return {
      text,
      count: 0,
      entryIds: [],
      matches: [],
      matchedRules: [],
    }
  }

  const alternatives = rules.map((rule) => escapeRegExp(rule.source)).join('|')

  if (!alternatives) {
    return {
      text,
      count: 0,
      entryIds: [],
      matches: [],
      matchedRules: [],
    }
  }

  // These boundaries stop short forms from matching inside a larger word.
  const matcher = new RegExp(
    `(^|[^A-Za-z0-9])(${alternatives})(?=$|[^A-Za-z0-9])`,
    'gi',
  )

  const ruleMap = new Map(
    rules.map((rule) => [normalize(rule.source), rule] as const),
  )

  const matches: ConversionMatch[] = []
  const entryIds = new Set<number>()
  const matchedRuleKeys = new Set<string>()

  const converted = text.replace(
    matcher,
    (
      wholeMatch: string,
      prefix: string,
      matchedSource: string,
      offset: number,
    ) => {
      const rule = ruleMap.get(normalize(matchedSource))
      if (!rule) return wholeMatch

      const start = offset + prefix.length
      const end = start + matchedSource.length

      matches.push({
        source: rule.source,
        matchedText: matchedSource,
        target: rule.target,
        entryId: rule.entryId,
        start,
        end,
      })

      entryIds.add(rule.entryId)
      matchedRuleKeys.add(normalize(rule.source))

      return `${prefix}${rule.target}`
    },
  )

  // Keep the same longest-first order used to build the rules. This is
  // important when one source phrase can contain another source phrase.
  const matchedRules = rules.filter((rule) =>
    matchedRuleKeys.has(normalize(rule.source)),
  )

  return {
    text: converted,
    count: matches.length,
    entryIds: Array.from(entryIds),
    matches,
    matchedRules,
  }
}
