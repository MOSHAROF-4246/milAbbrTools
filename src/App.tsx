import React from 'react'
import {
  Button,
  Input,
  Switch,
  Tab,
  TabList,
  Text,
  Tooltip,
} from '@fluentui/react-components'
import {
  ArrowRight20Regular,
  ArrowSync20Regular,
  ArrowUndo20Regular,
  Checkmark20Regular,
  ChevronDown16Regular,
  Copy20Regular,
  Dismiss20Regular,
  Filter20Regular,
  Flash20Regular,
  Info20Regular,
  MoreHorizontal20Regular,
  Search20Regular,
  Settings20Regular,
  Star20Filled,
  Star20Regular,
} from '@fluentui/react-icons'
import { useMilAbbrData } from './useMilAbbrData'
import {
  buildConversionRules,
  convertTextByRules,
} from './conversionEngine'
import { useOfficeSelection } from './useOfficeSelection'
import type { MilAbbrEntry } from './milAbbrData'
import {
  buildAlternativeIndex,
  getAlternativeEntries,
} from './alternativesEngine'
import './App.css'

type Mode = 'fullToAbbr' | 'abbrToFull'
type MainTab = 'convert' | 'library'
type LibraryTab = 'favorites' | 'recent' | 'categories'
type Overlay = 'settings' | 'stats' | 'about' | null

type RecentItem = {
  id: number
  full: string
  abbr: string
}

function readBool(key: string, fallback: boolean) {
  const value = localStorage.getItem(key)
  return value === null ? fallback : value === 'true'
}

function readMode(): Mode {
  return localStorage.getItem('milabbr.defaultMode') === 'abbrToFull'
    ? 'abbrToFull'
    : 'fullToAbbr'
}

function readNumberArray(key: string): number[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.map(Number).filter(Number.isFinite) : []
  } catch {
    return []
  }
}

function readRecent(): RecentItem[] {
  try {
    const value = JSON.parse(localStorage.getItem('milabbr.recent') ?? '[]')
    return Array.isArray(value) ? value.slice(0, 12) : []
  } catch {
    return []
  }
}

function formatDuration(seconds?: number) {
  if (
    typeof seconds !== 'number' ||
    !Number.isFinite(seconds) ||
    seconds < 0
  ) {
    return 'Calculating…'
  }

  if (seconds < 60) {
    return `${Math.max(1, Math.ceil(seconds))}s`
  }

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = Math.round(seconds % 60)

  if (minutes < 60) {
    return remainingSeconds > 0
      ? `${minutes}m ${remainingSeconds}s`
      : `${minutes}m`
  }

  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60

  return remainingMinutes > 0
    ? `${hours}h ${remainingMinutes}m`
    : `${hours}h`
}

export default function App() {
  const {
    snapshot,
    syncing,
    syncError,
    refresh,
    online,
    lastCheckedAt,
    cacheReady,
  } = useMilAbbrData()
  const entries = snapshot.entries
  const categories = snapshot.categories

  const [liveSuggestions, setLiveSuggestions] = React.useState(() =>
    readBool('milabbr.liveSuggestions', true),
  )
  const [isConverting, setIsConverting] = React.useState(false)
  const [isSlideConverting, setIsSlideConverting] = React.useState(false)

  const office = useOfficeSelection({
    // Do not poll Word/PowerPoint selection while a heavy conversion is
    // running. Competing Word.run calls noticeably slow large documents.
    liveWatch:
      liveSuggestions &&
      !isConverting &&
      !isSlideConverting,
  })

  const [mainTab, setMainTab] = React.useState<MainTab>('convert')
  const [defaultMode, setDefaultMode] = React.useState<Mode>(() => readMode())
  const [mode, setMode] = React.useState<Mode>(() => readMode())

  const conversionRules = React.useMemo(
    () => buildConversionRules(entries, mode),
    [entries, mode],
  )
  const [query, setQuery] = React.useState('')
  const [showActionLabels, setShowActionLabels] = React.useState(() =>
    readBool('milabbr.showActionLabels', true),
  )
  const [favorites, setFavorites] = React.useState<number[]>(() =>
    readNumberArray('milabbr.favorites'),
  )
  const [recentItems, setRecentItems] = React.useState<RecentItem[]>(readRecent)
  const [conversionCount, setConversionCount] = React.useState(0)
  const [conversionProgress, setConversionProgress] = React.useState<{
    completed: number
    total: number
    phase: string
    label?: string
    percent?: number
    elapsedSeconds?: number
    etaSeconds?: number
  } | null>(null)
  const [libraryTab, setLibraryTab] = React.useState<LibraryTab>('favorites')
  const [selectedCategory, setSelectedCategory] = React.useState('All categories')
  const [libraryCategory, setLibraryCategory] = React.useState('')
  const [showFilters, setShowFilters] = React.useState(false)
  const [selectedText, setSelectedText] = React.useState('Headquarters Company')
  const [convertedText, setConvertedText] = React.useState('HQ Coy')
  const [overlay, setOverlay] = React.useState<Overlay>(null)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const [copyMenu, setCopyMenu] = React.useState<string | null>(null)
  const [insertMenu, setInsertMenu] = React.useState<string | null>(null)
  const [alternativesOpen, setAlternativesOpen] = React.useState(false)
  const [resultAlternativesId, setResultAlternativesId] = React.useState<number | null>(null)

  React.useEffect(() => {
    localStorage.setItem('milabbr.defaultMode', defaultMode)
  }, [defaultMode])

  React.useEffect(() => {
    localStorage.setItem('milabbr.liveSuggestions', String(liveSuggestions))
  }, [liveSuggestions])

  React.useEffect(() => {
    if (
      !liveSuggestions ||
      (office.host !== 'Word' && office.host !== 'PowerPoint')
    ) {
      return
    }

    void office.refreshSelection()
  }, [liveSuggestions, office.host, office.refreshSelection])

  React.useEffect(() => {
    localStorage.setItem('milabbr.showActionLabels', String(showActionLabels))
  }, [showActionLabels])

  React.useEffect(() => {
    localStorage.setItem('milabbr.favorites', JSON.stringify(favorites))
  }, [favorites])

  React.useEffect(() => {
    localStorage.setItem('milabbr.recent', JSON.stringify(recentItems))
  }, [recentItems])

  React.useEffect(() => {
    if (!libraryCategory && categories[0]) {
      setLibraryCategory(categories[0])
    } else if (
      libraryCategory &&
      categories.length &&
      !categories.includes(libraryCategory)
    ) {
      setLibraryCategory(categories[0])
    }
  }, [categories, libraryCategory])

  React.useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2200)
    return () => window.clearTimeout(timer)
  }, [notice])

  React.useEffect(() => {
    if (
      (office.host !== 'Word' && office.host !== 'PowerPoint') ||
      office.selectedText === null
    ) {
      return
    }

    setSelectedText(office.selectedText)
  }, [office.host, office.selectedText])

  const selectionAnalysis = React.useMemo(
    () => convertTextByRules(selectedText, conversionRules),
    [selectedText, conversionRules],
  )

  React.useEffect(() => {
    setConvertedText(
      selectionAnalysis.count > 0 ? selectionAnalysis.text : '',
    )
  }, [selectionAnalysis])

  const liveContextText = React.useMemo(
    () => office.liveText || selectedText,
    [office.liveText, selectedText],
  )

  const liveContextAnalysis = React.useMemo(
    () => convertTextByRules(
      liveContextText,
      conversionRules,
    ),
    [liveContextText, conversionRules],
  )

  const alternativeIndex = React.useMemo(
    () => buildAlternativeIndex(entries, mode),
    [entries, mode],
  )

  const alternativeEntries = React.useMemo(
    () => getAlternativeEntries(selectedText, alternativeIndex),
    [selectedText, alternativeIndex],
  )

  const exactSelectionHasMapping = alternativeEntries.length > 0

  const liveMatchedEntries = React.useMemo(() => {
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    const seen = new Set<number>()
    const ordered: MilAbbrEntry[] = []

    for (const match of liveContextAnalysis.matches) {
      if (seen.has(match.entryId)) continue

      const entry = byId.get(match.entryId)
      if (!entry) continue

      seen.add(match.entryId)
      ordered.push(entry)
    }

    return ordered
  }, [entries, liveContextAnalysis.matches])

  const mappingSummary = React.useMemo(() => {
    const groups = new Map<
      string,
      {
        source: string
        target: string
        count: number
      }
    >()

    for (const match of selectionAnalysis.matches) {
      const key = `${match.source.toLocaleLowerCase()}\u0000${match.target.toLocaleLowerCase()}`
      const existing = groups.get(key)

      if (existing) {
        existing.count += 1
      } else {
        groups.set(key, {
          source: match.matchedText,
          target: match.target,
          count: 1,
        })
      }
    }

    return Array.from(groups.values())
  }, [selectionAnalysis.matches])

  const filteredEntries = React.useMemo(() => {
    const typedNeedle = query.trim().toLocaleLowerCase()
    const selectedNeedle = liveContextText
      .trim()
      .replace(/\s+/g, ' ')
      .toLocaleLowerCase()

    const buildLiveCandidates = (value: string) => {
      const normalized = value
        .replace(/[\r\n\v\f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()

      if (!normalized) return []

      const words = normalized.split(' ')
      const maxWords = Math.min(words.length, 7)
      const candidates: string[] = []

      for (let count = maxWords; count >= 1; count -= 1) {
        const candidate = words
          .slice(-count)
          .join(' ')
          .replace(/[.,;:!?]+$/g, '')
          .trim()

        if (candidate && !candidates.includes(candidate)) {
          candidates.push(candidate)
        }
      }

      return candidates
    }

    const categoryMatches = (item: MilAbbrEntry) =>
      selectedCategory === 'All categories' ||
      item.category === selectedCategory

    const scoreSourceMatch = (
      item: MilAbbrEntry,
      needle: string,
      allowTargetMatch: boolean,
    ) => {
      if (!needle) return Number.POSITIVE_INFINITY

      const source =
        mode === 'fullToAbbr'
          ? item.full.toLocaleLowerCase()
          : item.abbr.toLocaleLowerCase()

      const target =
        mode === 'fullToAbbr'
          ? item.abbr.toLocaleLowerCase()
          : item.full.toLocaleLowerCase()

      if (source === needle) return 0
      if (source.startsWith(needle)) return 1

      if (mode === 'fullToAbbr') {
        if (
          item.aliases.some(
            (alias) => alias.toLocaleLowerCase() === needle,
          )
        ) {
          return 0
        }

        if (
          item.aliases.some((alias) =>
            alias.toLocaleLowerCase().startsWith(needle),
          )
        ) {
          return 1
        }
      }

      if (source.includes(needle)) return 2

      if (
        mode === 'fullToAbbr' &&
        item.aliases.some((alias) =>
          alias.toLocaleLowerCase().includes(needle),
        )
      ) {
        return 2
      }

      if (
        item.searchTerms.some(
          (term) => term.toLocaleLowerCase() === needle,
        )
      ) {
        return 3
      }

      if (
        item.searchTerms.some((term) =>
          term.toLocaleLowerCase().startsWith(needle),
        )
      ) {
        return 4
      }

      if (
        item.searchTerms.some((term) =>
          term.toLocaleLowerCase().includes(needle),
        )
      ) {
        return 5
      }

      if (allowTargetMatch && target.includes(needle)) {
        return 6
      }

      return Number.POSITIVE_INFINITY
    }

    const rankEntries = (
      needle: string,
      allowTargetMatch: boolean,
      limit?: number,
    ) => {
      const ranked = entries
        .map((item) => ({
          item,
          score: scoreSourceMatch(
            item,
            needle,
            allowTargetMatch,
          ),
        }))
        .filter(
          ({ item, score }) =>
            categoryMatches(item) && Number.isFinite(score),
        )
        .sort((a, b) => {
          if (a.score !== b.score) return a.score - b.score

          if (b.item.priority !== a.item.priority) {
            return b.item.priority - a.item.priority
          }

          const aSource =
            mode === 'fullToAbbr'
              ? a.item.full
              : a.item.abbr
          const bSource =
            mode === 'fullToAbbr'
              ? b.item.full
              : b.item.abbr

          return aSource.localeCompare(bSource)
        })
        .map(({ item }) => item)

      return typeof limit === 'number'
        ? ranked.slice(0, limit)
        : ranked
    }

    // Manual Search always has priority over Live Suggestions.
    if (typedNeedle) {
      return rankEntries(typedNeedle, true)
    }

    if (liveSuggestions) {
      // For a paragraph, multi-shape selection, or any selection that already
      // contains known Mil Abbr phrases, show the mappings actually found in
      // that Office selection.
      if (liveMatchedEntries.length) {
        return liveMatchedEntries.filter(categoryMatches)
      }

      // No exact conversion yet: provide live partial suggestions for a short
      // selected fragment such as "Headquar" or "AW".
      //
      // Long unmatched paragraphs should not be treated as one giant search
      // query, so partial live matching is intentionally capped.
      if (selectedNeedle) {
        const candidates = buildLiveCandidates(selectedNeedle)

        for (const candidate of candidates) {
          if (candidate.length > 80) continue

          const ranked = rankEntries(
            candidate.toLocaleLowerCase(),
            false,
            20,
          )

          if (ranked.length) {
            return ranked
          }
        }
      }

      // Live Suggestions ON + no useful Office selection = no noisy 2,222-row
      // list. Wait for the user to select text or type in Search.
      return []
    }

    // Live Suggestions OFF: retain the normal browse-style suggestions list.
    return entries.filter(categoryMatches)
  }, [
    entries,
    query,
    liveContextText,
    liveSuggestions,
    selectedCategory,
    mode,
    liveMatchedEntries,
  ])

  // Rendering thousands of Office task-pane rows at once is expensive.
  // Keep the full match count, but only mount a practical number of rows.
  const visibleEntries = React.useMemo(() => {
    if (query.trim()) {
      return filteredEntries.slice(0, 100)
    }

    if (liveSuggestions) {
      return filteredEntries.slice(0, 20)
    }

    return filteredEntries.slice(0, 40)
  }, [filteredEntries, query, liveSuggestions])

  React.useEffect(() => {
    setAlternativesOpen(false)
  }, [selectedText, mode])

  React.useEffect(() => {
    setResultAlternativesId(null)
  }, [query, mode])

  const categoryEntries = React.useMemo(
    () => entries.filter((entry) => entry.category === libraryCategory),
    [entries, libraryCategory],
  )

  const favoriteEntries = React.useMemo(
    () => entries.filter((entry) => favorites.includes(entry.id)),
    [entries, favorites],
  )

  const toggleFavorite = (id: number) => {
    setFavorites((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    )
  }

  const rememberRecent = (entry: Pick<MilAbbrEntry, 'id' | 'full' | 'abbr'>) => {
    setRecentItems((current) => {
      const withoutCurrent = current.filter((item) => item.id !== entry.id)
      return [entry, ...withoutCurrent].slice(0, 12)
    })
  }

  const copyValue = async (value: string, entry?: MilAbbrEntry) => {
    try {
      await navigator.clipboard.writeText(value)
      if (entry) rememberRecent(entry)
      setNotice(`Copied: ${value}`)
    } catch {
      setNotice('Copy failed. Please allow clipboard access.')
    }
    setCopyMenu(null)
  }

  const insertValue = async (value: string, entry?: MilAbbrEntry) => {
    if (office.host === 'Word' || office.host === 'PowerPoint') {
      try {
        await office.insertAtCursor(`${value} `)
        if (entry) rememberRecent(entry)
        setNotice(`Inserted in ${office.host}: ${value}`)
        setInsertMenu(null)
        return
      } catch (error) {
        setNotice(
          error instanceof Error
            ? error.message
            : `Insert failed in ${office.host}.`,
        )
        return
      }
    }

    await copyValue(value, entry)
    setInsertMenu(null)
    setNotice(
      'Copied. Open Mil Abbr inside Word or PowerPoint to insert at the cursor point.',
    )
  }

  const resultValue = (entry: MilAbbrEntry) =>
    mode === 'fullToAbbr' ? entry.abbr : entry.full

  const sourceValue = (entry: MilAbbrEntry) =>
    mode === 'fullToAbbr' ? entry.full : entry.abbr

  const handleConvert = async () => {
    const preview = selectionAnalysis

    if (preview.count === 0) {
      setNotice('No convertible Mil Abbr phrase was found in the selection.')
      return
    }

    setIsConverting(true)

    try {
      if (office.host === 'Word' || office.host === 'PowerPoint') {
        // Word receives only rules that occur in the selection.
        // PowerPoint receives the exact match offsets from the same local
        // analysis and replaces them from end to start.
        setConversionProgress({
          completed: 0,
          total: Math.max(preview.matches.length, 1),
          phase: 'preparing',
          label: 'Preparing conversion',
          percent: 0,
          elapsedSeconds: 0,
        })

        const result = await office.replaceKnownPhrases(
          preview.matchedRules,
          preview.matches,
          (progress) => setConversionProgress(progress),
        )

        if (result.count === 0) {
          setNotice(
            `The preview found mappings, but ${office.host} could not replace them. Reselect the text and try again.`,
          )
          return
        }

        setConversionCount((count) => count + result.count)

        for (const entryId of result.entryIds) {
          const entry = entries.find((item) => item.id === entryId)
          if (entry) rememberRecent(entry)
        }

        await office.refreshSelection()

        setNotice(
          result.count === 1
            ? `Converted 1 phrase in ${office.host}.`
            : `Converted ${result.count} phrases in ${office.host}.`,
        )
        return
      }

      setConvertedText(preview.text)
      setSelectedText(preview.text)
      setConversionCount((count) => count + preview.count)

      for (const entryId of preview.entryIds) {
        const entry = entries.find((item) => item.id === entryId)
        if (entry) rememberRecent(entry)
      }

      setNotice(
        preview.count === 1
          ? 'Converted 1 phrase.'
          : `Converted ${preview.count} phrases.`,
      )
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Word conversion failed.',
      )
    } finally {
      setIsConverting(false)
      setConversionProgress(null)
    }
  }

  const applyAlternative = async (entry: MilAbbrEntry) => {
    const result = resultValue(entry)

    if (office.host === 'Word' || office.host === 'PowerPoint') {
      try {
        await office.replaceSelection(result)
        setConvertedText(result)
        setConversionCount((count) => count + 1)
        rememberRecent(entry)
        setAlternativesOpen(false)
        setNotice(`Converted using alternative: ${result}`)
        return
      } catch (error) {
        setNotice(
          error instanceof Error
            ? error.message
            : `Alternative conversion failed in ${office.host}.`,
        )
        return
      }
    }

    setSelectedText(result)
    setConvertedText(result)
    setConversionCount((count) => count + 1)
    rememberRecent(entry)
    setAlternativesOpen(false)
    setNotice(`Selected alternative: ${result}`)
  }

  const swapMode = (nextMode: Mode) => {
    setMode(nextMode)
    setQuery('')
    setCopyMenu(null)
    setInsertMenu(null)
    setAlternativesOpen(false)
    setResultAlternativesId(null)

    if (office.host === 'Word' || office.host === 'PowerPoint') {
      void office.refreshSelection()
      return
    }

    const example = entries[0]
    if (example) {
      setSelectedText(
        nextMode === 'fullToAbbr' ? example.full : example.abbr,
      )
      setConvertedText(
        nextMode === 'fullToAbbr' ? example.abbr : example.full,
      )
    }
  }

  const setDefaultAndCurrentMode = (nextMode: Mode) => {
    setDefaultMode(nextMode)
    swapMode(nextMode)
  }

  const handleConvertCurrentSlide = async () => {
    if (office.host !== 'PowerPoint') return

    setIsSlideConverting(true)
    setMoreOpen(false)

    try {
      setConversionProgress({
        completed: 0,
        total: 1,
        phase: 'preparing',
        label: 'Preparing slide',
        percent: 0,
        elapsedSeconds: 0,
      })

      const result = await office.convertCurrentSlide(
        conversionRules,
        (progress) => setConversionProgress(progress),
      )

      if (result.count === 0) {
        const skipped = [
          result.skippedGroups
            ? `${result.skippedGroups} group(s)`
            : '',
          result.skippedTables
            ? `${result.skippedTables} table(s)`
            : '',
        ].filter(Boolean)

        setNotice(
          skipped.length
            ? `No convertible text found. Skipped ${skipped.join(' and ')} because this PowerPoint build lacks the required advanced API.`
            : 'No convertible Mil Abbr phrase was found on the current slide.',
        )
        return
      }

      setConversionCount((count) => count + result.count)

      for (const entryId of result.entryIds) {
        const entry = entries.find((item) => item.id === entryId)
        if (entry) rememberRecent(entry)
      }

      const skipped = [
        result.skippedGroups
          ? `${result.skippedGroups} group(s)`
          : '',
        result.skippedTables
          ? `${result.skippedTables} table(s)`
          : '',
      ].filter(Boolean)

      setNotice(
        skipped.length
          ? `Converted ${result.count} phrase(s) in ${result.textShapes} text shape(s). Skipped ${skipped.join(' and ')}.`
          : `Converted ${result.count} phrase(s) across ${result.textShapes} text shape(s) on the current slide.`,
      )
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Current-slide conversion failed.',
      )
    } finally {
      setIsSlideConverting(false)
      setConversionProgress(null)
    }
  }

  const lastCheckedLabel = React.useMemo(() => {
    if (!lastCheckedAt) {
      return 'Not checked yet'
    }

    const value = new Date(lastCheckedAt)

    if (Number.isNaN(value.getTime())) {
      return 'Unknown'
    }

    return value.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
  }, [lastCheckedAt])

  const checkDatabase = async () => {
    const beforeVersion = snapshot.version
    const result = await refresh()

    if (!online && result.source === 'cache') {
      setNotice(
        `Offline. Database v${result.version} is ready from local storage.`,
      )
    } else if (
      result.source === 'cloud' &&
      result.version !== beforeVersion
    ) {
      setNotice(
        `Database updated to v${result.version} and saved for offline use.`,
      )
    } else if (
      result.source === 'cloud' ||
      result.source === 'cache'
    ) {
      setNotice(
        `Database v${result.version} is already up to date. Offline copy is ready.`,
      )
    } else {
      setNotice(
        'Local cache is unavailable. Using the limited built-in database.',
      )
    }

    setMoreOpen(false)
  }

  const resetSession = () => {
    setConversionCount(0)
    setQuery('')
    setSelectedCategory('All categories')
    setNotice('Session statistics reset.')
    setMoreOpen(false)
  }

  const handleOfficeUndo = async () => {
    if (office.host !== 'Word' && office.host !== 'PowerPoint') {
      setNotice(
        'Undo is available when Mil Abbr is running inside Microsoft Office.',
      )
      return
    }

    try {
      const undone = await office.undo()

      if (undone) {
        await office.refreshSelection()
        setNotice(`${office.host} undo completed.`)
      } else {
        setNotice(`There is no ${office.host} action available to undo.`)
      }
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : `${office.host} undo failed.`,
      )
    }
  }

  const statusText =
    snapshot.source === 'cloud'
      ? `Database v${snapshot.version} • Updated & offline ready`
      : snapshot.source === 'cache'
        ? online
          ? `Database v${snapshot.version} • Offline ready`
          : `Database v${snapshot.version} • Offline`
        : cacheReady
          ? `Database ${snapshot.version} • Limited fallback`
          : 'Loading local database…'

  const renderActionButtons = (
    key: string,
    entry: MilAbbrEntry,
  ) => (
    <div className="result-actions">
      <div className="copy-wrap">
        <Tooltip content="Choose what to insert" relationship="label">
          <button
            type="button"
            className="inline-action copy-trigger"
            onClick={() => {
              setCopyMenu(null)
              setInsertMenu((current) => (current === key ? null : key))
            }}
            aria-label="Insert abbreviation or full form"
          >
            <ArrowRight20Regular />
            {showActionLabels && <span>Insert</span>}
            <ChevronDown16Regular />
          </button>
        </Tooltip>

        {insertMenu === key && (
          <div className="copy-menu">
            <button
              type="button"
              onClick={() => void insertValue(entry.abbr, entry)}
            >
              <span className="copy-menu-label">Abbreviation</span>
              <b>{entry.abbr}</b>
            </button>

            <button
              type="button"
              onClick={() => void insertValue(entry.full, entry)}
            >
              <span className="copy-menu-label">Full form</span>
              <b>{entry.full}</b>
            </button>
          </div>
        )}
      </div>

      <div className="copy-wrap">
        <Tooltip content="Choose what to copy" relationship="label">
          <button
            type="button"
            className="inline-action copy-trigger"
            onClick={() => {
              setInsertMenu(null)
              setCopyMenu((current) => (current === key ? null : key))
            }}
            aria-label="Copy abbreviation or full form"
          >
            <Copy20Regular />
            {showActionLabels && <span>Copy</span>}
            <ChevronDown16Regular />
          </button>
        </Tooltip>

        {copyMenu === key && (
          <div className="copy-menu">
            <button
              type="button"
              onClick={() => void copyValue(entry.abbr, entry)}
            >
              <span className="copy-menu-label">Abbreviation</span>
              <b>{entry.abbr}</b>
            </button>

            <button
              type="button"
              onClick={() => void copyValue(entry.full, entry)}
            >
              <span className="copy-menu-label">Full form</span>
              <b>{entry.full}</b>
            </button>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <main
      className="app-shell"
      onClick={() => {
        if (copyMenu) setCopyMenu(null)
        if (insertMenu) setInsertMenu(null)
      }}
    >
      <header className="topbar">
        <div className="brand">
          <div className="app-logo" aria-label="Mil Abbr Tools logo">Ab</div>
          <div className="brand-copy">
            <Text weight="semibold" size={400}>Mil Abbr Tools</Text>
            <Text
              size={200}
              className={
                snapshot.source === 'builtin'
                  ? 'database-status database-status-offline'
                  : 'database-status'
              }
            >
              {syncing ? 'Checking database…' : statusText}
            </Text>
          </div>
        </div>

        <div className="top-actions">
          <Tooltip content="Settings" relationship="label">
            <Button
              appearance={overlay === 'settings' ? 'primary' : 'subtle'}
              size="small"
              icon={<Settings20Regular />}
              onClick={(event) => {
                event.stopPropagation()
                setMoreOpen(false)
                setOverlay((current) =>
                  current === 'settings' ? null : 'settings',
                )
              }}
            />
          </Tooltip>

          <div className="more-wrap">
            <Tooltip content="More" relationship="label">
              <Button
                appearance={moreOpen ? 'primary' : 'subtle'}
                size="small"
                icon={<MoreHorizontal20Regular />}
                onClick={(event) => {
                  event.stopPropagation()
                  setOverlay(null)
                  setMoreOpen((value) => !value)
                }}
              />
            </Tooltip>

            {moreOpen && (
              <div
                className="more-menu"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => void checkDatabase()}
                >
                  <ArrowSync20Regular />
                  <span>
                    <b>{syncing ? 'Checking…' : 'Check database'}</b>
                    <small>Last check: {lastCheckedLabel}</small>
                  </span>
                </button>

                {office.host === 'PowerPoint' && (
                  <button
                    type="button"
                    disabled={isSlideConverting}
                    onClick={() => void handleConvertCurrentSlide()}
                  >
                    <Flash20Regular />
                    <span>
                      <b>
                        {isSlideConverting
                          ? 'Converting slide…'
                          : 'Convert current slide'}
                      </b>
                      <small>All supported text shapes</small>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOverlay('stats')
                    setMoreOpen(false)
                  }}
                >
                  <Checkmark20Regular />
                  <span>
                    <b>Statistics</b>
                    <small>Session conversions</small>
                  </span>
                </button>

                <button type="button" onClick={resetSession}>
                  <ArrowUndo20Regular />
                  <span>
                    <b>Reset session</b>
                    <small>Clear temporary counters</small>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOverlay('about')
                    setMoreOpen(false)
                  }}
                >
                  <Info20Regular />
                  <span>
                    <b>About</b>
                    <small>Mil Abbr Tools information</small>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <TabList
        className="main-tabs"
        selectedValue={mainTab}
        onTabSelect={(_, data) => {
          setOverlay(null)
          setMoreOpen(false)
          setCopyMenu(null)
          setInsertMenu(null)
          setMainTab(data.value as MainTab)
        }}
        size="small"
      >
        <Tab value="convert">Convert</Tab>
        <Tab value="library">Library</Tab>
      </TabList>

      {mainTab === 'convert' ? (
        <section className="content convert-content">
          <div className="mode-switch" role="group" aria-label="Conversion mode">
            <button
              type="button"
              className={mode === 'fullToAbbr' ? 'mode-button active' : 'mode-button'}
              onClick={() => swapMode('fullToAbbr')}
            >
              Full → Abbr
            </button>
            <button
              type="button"
              className={mode === 'abbrToFull' ? 'mode-button active' : 'mode-button'}
              onClick={() => swapMode('abbrToFull')}
            >
              Abbr → Full
            </button>
          </div>

          <div className="search-row">
            <Input
              className="search-input"
              value={query}
              onChange={(_, data) => setQuery(data.value)}
              contentBefore={<Search20Regular />}
              contentAfter={
                query ? (
                  <Tooltip content="Clear search" relationship="label">
                    <button
                      type="button"
                      className="search-clear-button"
                      aria-label="Clear search"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setQuery('')}
                    >
                      <Dismiss20Regular />
                    </button>
                  </Tooltip>
                ) : undefined
              }
              placeholder={
                mode === 'fullToAbbr'
                  ? 'Search full form...'
                  : 'Search abbreviation...'
              }
              size="medium"
            />

            <Tooltip content="Filter by category" relationship="label">
              <Button
                appearance={showFilters ? 'primary' : 'secondary'}
                icon={<Filter20Regular />}
                onClick={() => setShowFilters((value) => !value)}
              />
            </Tooltip>
          </div>

          {showFilters && (
            <div className="filter-panel">
              <div className="filter-head">
                <Text size={200} weight="semibold">Category</Text>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => setShowFilters(false)}
                >
                  Done
                </button>
              </div>

              <div className="category-wrap">
                {['All categories', ...categories].map((category) => (
                  <button
                    type="button"
                    key={category}
                    onClick={() => setSelectedCategory(category)}
                    className={
                      selectedCategory === category
                        ? 'category-chip selected'
                        : 'category-chip'
                    }
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!query && (
            <div className="selection-block">
              <div className="section-heading">
                <Text weight="semibold" size={200}>Selected Text</Text>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    setSelectedText('')
                    setConvertedText('')
                    setAlternativesOpen(false)
                  }}
                >
                  Clear
                </button>
              </div>

              <div className="selected-card">
                <div>
                  <span className="selected-label">Original</span>
                  <strong>{selectedText || 'No text selected'}</strong>

                  {office.host === 'Word' &&
                    office.selectionKind === 'cursorWord' && (
                      <small className="cursor-word-hint">
                        Word under cursor point
                      </small>
                    )}
                </div>
                <div className="selection-divider">→</div>
                <div>
                  <span className="selected-label">Result</span>
                  <strong>{convertedText || '—'}</strong>
                </div>
              </div>

              <div className="action-row">
                <Button
                  appearance="primary"
                  className="convert-button"
                  icon={<ArrowSync20Regular />}
                  disabled={isConverting || selectionAnalysis.count === 0}
                  onClick={() => void handleConvert()}
                >
                  {isConverting
                    ? 'Converting…'
                    : selectionAnalysis.count > 1
                      ? `Convert ${selectionAnalysis.count}`
                      : 'Convert'}
                </Button>

                {alternativeEntries.length > 1 ? (
                  <Button
                    appearance={alternativesOpen ? 'primary' : 'secondary'}
                    onClick={() =>
                      setAlternativesOpen((current) => !current)
                    }
                  >
                    {`Alternatives (${alternativeEntries.length})`}
                  </Button>
                ) : (
                  <Tooltip
                    content={
                      selectionAnalysis.count > 0 && !exactSelectionHasMapping
                        ? 'Select one source phrase if you want to choose between its alternative mappings.'
                        : alternativeEntries.length === 1
                          ? 'This selected source has only one exact database mapping.'
                          : 'No exact database mapping was found for this selection.'
                    }
                    relationship="description"
                  >
                    <span className="disabled-button-wrap">
                      <Button appearance="secondary" disabled>
                        Alternatives
                      </Button>
                    </span>
                  </Tooltip>
                )}
              </div>

              {selectedText.trim() &&
                exactSelectionHasMapping &&
                alternativeEntries.length === 1 && (
                  <div className="mapping-status single">
                    One exact mapping exists for “{selectedText.trim()}”.
                  </div>
                )}

              {selectedText.trim() &&
                !exactSelectionHasMapping &&
                selectionAnalysis.count > 0 && (
                  <div className="mapping-status block">
                    <strong>
                      {selectionAnalysis.count} convertible phrase
                      {selectionAnalysis.count === 1 ? '' : 's'} detected.
                    </strong>
                    <span>
                      Convert will replace only known phrases and leave the
                      remaining text unchanged.
                    </span>
                  </div>
                )}

              {selectedText.trim() && selectionAnalysis.count === 0 && (
                <div className="mapping-status none">
                  No convertible Mil Abbr phrase was found in this selection.
                </div>
              )}

              {mappingSummary.length > 0 && (
                <div className="mapping-summary">
                  <div className="mapping-summary-head">
                    <span>Detected mappings</span>
                    <b>{selectionAnalysis.count} replacement{selectionAnalysis.count === 1 ? '' : 's'}</b>
                  </div>

                  <div className="mapping-summary-list">
                    {mappingSummary.slice(0, 8).map((mapping, index) => (
                      <div
                        className="mapping-summary-row"
                        key={`${mapping.source}-${mapping.target}-${index}`}
                      >
                        <span>{mapping.source}</span>
                        <span className="mapping-arrow">→</span>
                        <strong>{mapping.target}</strong>
                        {mapping.count > 1 && (
                          <small>×{mapping.count}</small>
                        )}
                      </div>
                    ))}
                  </div>

                  {mappingSummary.length > 8 && (
                    <div className="mapping-summary-more">
                      +{mappingSummary.length - 8} more mapping
                      {mappingSummary.length - 8 === 1 ? '' : 's'}
                    </div>
                  )}
                </div>
              )}

              {alternativesOpen && alternativeEntries.length > 1 && (
                <div className="alternatives-panel">
                  <div className="alternatives-head">
                    <div>
                      <Text weight="semibold" size={200}>
                        Choose an alternative
                      </Text>
                      <Text size={100} className="alternatives-help">
                        The default Convert button uses the first preferred match.
                      </Text>
                    </div>

                    <button
                      type="button"
                      className="text-action"
                      onClick={() => setAlternativesOpen(false)}
                    >
                      Close
                    </button>
                  </div>

                  <div className="alternatives-list">
                    {alternativeEntries.map((entry, index) => (
                      <div className="alternative-row" key={entry.id}>
                        <div className="alternative-index">
                          {index + 1}
                        </div>

                        <div className="alternative-copy">
                          <strong>{resultValue(entry)}</strong>
                          <span>{sourceValue(entry)}</span>
                          <small>{entry.category}</small>
                        </div>

                        <Button
                          appearance={index === 0 ? 'primary' : 'secondary'}
                          size="small"
                          onClick={() => void applyAlternative(entry)}
                        >
                          Use
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="section-heading suggestions-title">
            <Text weight="semibold" size={200}>
              {query
                ? 'Search Results'
                : liveSuggestions
                  ? 'Live Suggestions'
                  : 'Suggestions'}
            </Text>

            <Text size={100} className="result-count">
              {query.trim()
                ? `${filteredEntries.length} results${
                    filteredEntries.length > visibleEntries.length
                      ? ` · showing ${visibleEntries.length}`
                      : ''
                  }`
                : liveSuggestions
                  ? liveContextText.trim()
                    ? liveContextAnalysis.count > 0
                      ? `${liveContextAnalysis.count} replacements · ${filteredEntries.length} mappings`
                      : `${filteredEntries.length} suggestions`
                    : 'Waiting for selection'
                  : `${filteredEntries.length} results${
                      filteredEntries.length > visibleEntries.length
                        ? ` · showing ${visibleEntries.length}`
                        : ''
                    }`}
            </Text>
          </div>

          <div className="suggestion-list">
            {visibleEntries.map((item) => {
              const isFavorite = favorites.includes(item.id)
              const valueToInsert = resultValue(item)
              const rowAlternatives = getAlternativeEntries(
                sourceValue(item),
                alternativeIndex,
              )
              const hasAlternatives = rowAlternatives.length > 1
              const rowAlternativesOpen =
                resultAlternativesId === item.id && hasAlternatives

              return (
                <React.Fragment key={item.id}>
                  <div className="suggestion-item">
                    <div className="mini-logo">Ab</div>

                    <div className="suggestion-copy">
                      <span className="suggestion-primary">
                        {sourceValue(item)}
                      </span>
                      <span className="suggestion-secondary">
                        {valueToInsert}
                      </span>
                      <span className="suggestion-category">
                        {item.category}
                      </span>

                      {hasAlternatives ? (
                        <button
                          type="button"
                          className="result-alternatives-trigger available"
                          onClick={(event) => {
                            event.stopPropagation()
                            setCopyMenu(null)
                            setInsertMenu(null)
                            setResultAlternativesId((current) =>
                              current === item.id ? null : item.id,
                            )
                          }}
                          title={`Show ${rowAlternatives.length} valid mappings`}
                        >
                          {`Alternatives (${rowAlternatives.length})`}
                          <ChevronDown16Regular />
                        </button>
                      ) : (
                        <span
                          className="single-mapping-badge"
                          title="This source has only one exact database mapping"
                        >
                          Single mapping
                        </span>
                      )}
                    </div>

                    <div
                      className="suggestion-actions"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {renderActionButtons(
                        `convert-${item.id}`,
                        item,
                      )}

                      <button
                        type="button"
                        className="favorite-button"
                        aria-label={
                          isFavorite
                            ? 'Remove from favorites'
                            : 'Add to favorites'
                        }
                        onClick={() => toggleFavorite(item.id)}
                      >
                        {isFavorite ? <Star20Filled /> : <Star20Regular />}
                      </button>
                    </div>
                  </div>

                  {rowAlternativesOpen && (
                    <div
                      className="result-alternatives-panel"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="result-alternatives-heading">
                        <div>
                          <strong>Alternative mappings</strong>
                          <span>
                            Choose any valid mapping, then Insert or Copy.
                          </span>
                        </div>

                        <button
                          type="button"
                          className="text-action"
                          onClick={() => setResultAlternativesId(null)}
                        >
                          Close
                        </button>
                      </div>

                      <div className="result-alternatives-list">
                        {rowAlternatives.map((alternative, index) => (
                          <div
                            className="result-alternative-row"
                            key={alternative.id}
                          >
                            <div className="alternative-index">
                              {index + 1}
                            </div>

                            <div className="alternative-copy">
                              <strong>{resultValue(alternative)}</strong>
                              <span>{sourceValue(alternative)}</span>
                              <small>{alternative.category}</small>
                            </div>

                            <div className="result-alternative-actions">
                              {renderActionButtons(
                                `result-alt-${item.id}-${alternative.id}`,
                                alternative,
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              )
            })}

            {!filteredEntries.length && (
              <div className="empty-state">
                {liveSuggestions && !query.trim()
                  ? liveContextText.trim()
                    ? 'No live suggestion found for the current Word/PowerPoint context.'
                    : 'Select text, or place the caret after a word in Word, to see live suggestions.'
                  : 'No matching abbreviation found.'}
              </div>
            )}
          </div>

          <div className="live-row">
            <div className="live-label">
              <Flash20Regular />
              <span>Live Suggestions</span>
            </div>
            <Switch
              checked={liveSuggestions}
              onChange={(_, data) => setLiveSuggestions(data.checked)}
              aria-label="Live suggestions"
            />
          </div>
        </section>
      ) : (
        <section className="content library-content">
          <TabList
            selectedValue={libraryTab}
            onTabSelect={(_, data) => {
              setCopyMenu(null)
              setInsertMenu(null)
              setLibraryTab(data.value as LibraryTab)
            }}
            size="small"
          >
            <Tab value="favorites">Favorites</Tab>
            <Tab value="recent">Recent</Tab>
            <Tab value="categories">Categories</Tab>
          </TabList>

          {libraryTab === 'favorites' && (
            <div className="library-list">
              {favoriteEntries.map((entry) => (
                <div className="library-item" key={entry.id}>
                  <div className="library-copy">
                    <div className="library-primary">{entry.full}</div>
                    <div className="library-secondary">{entry.abbr}</div>
                    <div className="library-meta">{entry.category}</div>
                  </div>

                  <div
                    className="library-actions"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {renderActionButtons(
                      `fav-${entry.id}`,
                      entry,
                    )}

                    <Tooltip content="Remove from favorites" relationship="label">
                      <button
                        type="button"
                        className="favorite-button"
                        aria-label="Remove from favorites"
                        onClick={() => toggleFavorite(entry.id)}
                      >
                        <Star20Filled />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              ))}

              {!favoriteEntries.length && (
                <div className="empty-state">
                  No favorites yet. Add them from Convert.
                </div>
              )}
            </div>
          )}

          {libraryTab === 'recent' && (
            <div className="library-list">
              {recentItems.map((recent) => {
                const entry =
                  entries.find((item) => item.id === recent.id) ?? {
                    id: recent.id,
                    full: recent.full,
                    abbr: recent.abbr,
                    category: 'Recent',
                    aliases: [],
                    searchTerms: [],
                    priority: 0,
                  }

                return (
                  <div className="library-item" key={`${recent.id}-${recent.full}`}>
                    <div className="library-copy">
                      <div className="library-primary">{recent.full}</div>
                      <div className="library-secondary">{recent.abbr}</div>
                      <div className="library-meta">Recently used</div>
                    </div>

                    <div
                      className="library-actions"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {renderActionButtons(
                        `recent-${recent.id}`,
                        entry,
                      )}
                    </div>
                  </div>
                )
              })}

              {!recentItems.length && (
                <div className="empty-state">
                  Your recent Insert/Copy/Convert items will appear here.
                </div>
              )}
            </div>
          )}

          {libraryTab === 'categories' && (
            <div className="categories-layout">
              <div className="category-strip">
                {categories.map((category) => (
                  <button
                    type="button"
                    key={category}
                    className={
                      libraryCategory === category
                        ? 'library-category selected'
                        : 'library-category'
                    }
                    onClick={() => setLibraryCategory(category)}
                  >
                    {category}
                    <span>
                      {entries.filter((entry) => entry.category === category).length}
                    </span>
                  </button>
                ))}
              </div>

              <div className="category-result-head">
                <Text weight="semibold" size={200}>
                  {libraryCategory || 'Categories'}
                </Text>
                <Text size={100} className="result-count">
                  {categoryEntries.length} items
                </Text>
              </div>

              <div className="library-list">
                {categoryEntries.map((entry) => (
                  <div className="library-item" key={entry.id}>
                    <div className="library-copy">
                      <div className="library-primary">{entry.full}</div>
                      <div className="library-secondary">{entry.abbr}</div>
                    </div>

                    <div
                      className="library-actions"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {renderActionButtons(
                        `cat-${entry.id}`,
                        entry,
                      )}
                    </div>
                  </div>
                ))}

                {!categoryEntries.length && (
                  <div className="empty-state">
                    No entries in this category.
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <footer className="statusbar">
        <button
          type="button"
          className="status-action"
          onClick={() => void handleOfficeUndo()}
          title="Undo the last Office action"
        >
          <ArrowUndo20Regular />
          <span>Undo</span>
        </button>

        <div className="conversion-status">
          <Checkmark20Regular />
          <span>{conversionCount} converted</span>
        </div>

        <Button
          appearance="subtle"
          size="small"
          icon={<MoreHorizontal20Regular />}
          onClick={(event) => {
            event.stopPropagation()
            setMoreOpen((value) => !value)
          }}
        />
      </footer>

      {notice && <div className="notice-toast">{notice}</div>}

      {conversionProgress && (
        <div className="conversion-progress" aria-live="polite">
          <div className="conversion-progress-top">
            <span>
              {conversionProgress.label ||
                (conversionProgress.phase === 'preparing'
                  ? 'Preparing conversion'
                  : conversionProgress.phase === 'searching'
                    ? 'Scanning text'
                    : conversionProgress.phase === 'formatting'
                      ? 'Reading formatting'
                      : conversionProgress.phase === 'replacing'
                        ? 'Applying replacements'
                        : 'Finishing')}
            </span>

            <b>
              {`${Math.round(
                conversionProgress.percent ??
                  (conversionProgress.total > 0
                    ? Math.min(
                        100,
                        (conversionProgress.completed /
                          conversionProgress.total) *
                          100,
                      )
                    : 0),
              )}%`}
            </b>
          </div>

          <div className="conversion-progress-track">
            <div
              className="conversion-progress-bar"
              style={{
                width: `${Math.max(
                  0,
                  Math.min(
                    100,
                    conversionProgress.percent ??
                      (conversionProgress.total > 0
                        ? (conversionProgress.completed /
                            conversionProgress.total) *
                          100
                        : 0),
                  ),
                )}%`,
              }}
            />
          </div>

          <div className="conversion-progress-time">
            <span>
              {conversionProgress.phase === 'finalizing'
                ? 'Almost done'
                : conversionProgress.etaSeconds !== undefined
                  ? `About ${formatDuration(
                      conversionProgress.etaSeconds,
                    )} remaining`
                  : 'Estimating time remaining…'}
            </span>

            {conversionProgress.elapsedSeconds !== undefined && (
              <small>
                Elapsed{' '}
                {formatDuration(
                  conversionProgress.elapsedSeconds,
                )}
              </small>
            )}
          </div>
        </div>
      )}

      {overlay && (
        <div className="overlay-panel">
          <div className="overlay-head">
            <div>
              <Text weight="semibold" size={400}>
                {overlay === 'settings' && 'Settings'}
                {overlay === 'stats' && 'Statistics'}
                {overlay === 'about' && 'About Mil Abbr Tools'}
              </Text>

              <Text size={200} className="overlay-subtitle">
                {overlay === 'settings' && 'Personalize the task pane'}
                {overlay === 'stats' && 'Current session summary'}
                {overlay === 'about' && 'Office-style abbreviation assistant'}
              </Text>
            </div>

            <Button
              appearance="subtle"
              size="small"
              icon={<Dismiss20Regular />}
              onClick={() => setOverlay(null)}
            />
          </div>

          {overlay === 'settings' && (
            <div className="settings-body">
              <div className="settings-group">
                <Text weight="semibold" size={200}>
                  Default conversion mode
                </Text>

                <div className="mode-switch setting-mode">
                  <button
                    type="button"
                    className={
                      defaultMode === 'fullToAbbr'
                        ? 'mode-button active'
                        : 'mode-button'
                    }
                    onClick={() => setDefaultAndCurrentMode('fullToAbbr')}
                  >
                    Full → Abbr
                  </button>

                  <button
                    type="button"
                    className={
                      defaultMode === 'abbrToFull'
                        ? 'mode-button active'
                        : 'mode-button'
                    }
                    onClick={() => setDefaultAndCurrentMode('abbrToFull')}
                  >
                    Abbr → Full
                  </button>
                </div>
              </div>

              <label className="setting-row">
                <span>
                  <b>Live suggestions</b>
                  <small>Update suggestions while you work</small>
                </span>

                <Switch
                  checked={liveSuggestions}
                  onChange={(_, data) =>
                    setLiveSuggestions(data.checked)
                  }
                />
              </label>

              <label className="setting-row">
                <span>
                  <b>Show Insert / Copy text</b>
                  <small>Use icon-only actions when disabled</small>
                </span>

                <Switch
                  checked={showActionLabels}
                  onChange={(_, data) =>
                    setShowActionLabels(data.checked)
                  }
                />
              </label>

              <div className="settings-note">
                Offline-first database: Mil Abbr opens from IndexedDB immediately,
                checks only the published release version in the background, and
                downloads the full dictionary only when a new version exists.
              </div>
            </div>
          )}

          {overlay === 'stats' && (
            <div className="stats-body">
              <div className="stat-card">
                <strong>{conversionCount}</strong>
                <span>Converted this session</span>
              </div>

              <Button
                appearance="secondary"
                onClick={resetSession}
              >
                Reset session statistics
              </Button>
            </div>
          )}

          {overlay === 'about' && (
            <div className="about-body">
              <div className="about-logo">Ab</div>
              <Text weight="semibold" size={500}>Mil Abbr Tools</Text>
              <Text size={200}>Microsoft Office Abbreviation Assistant</Text>

              <p>
                Full → Abbr first, offline-first IndexedDB dictionary,
                release-aware cloud updates, and a permanent built-in fallback.
              </p>

              <div className="developer-card">
                <span>Developed by</span>
                <b>4063925 Sainik Md. Mosharof Hossain</b>
                <small>64 E Bengal</small>
              </div>

              <div className="about-meta">
                <span>Database</span><b>v{snapshot.version}</b>
                <span>Data source</span><b>{snapshot.source}</b>
                <span>Records</span><b>{entries.length}</b>
                <span>Connectivity</span><b>{online ? 'Online' : 'Offline'}</b>
                <span>Last DB check</span><b>{lastCheckedLabel}</b>
                <span>Office host</span><b>{office.host}</b>
              </div>

              <div className="copyright-note">
                © 2026 Md. Mosharof Hossain. All rights reserved.
                <br />
                Mil Abbr Tools and its original interface, source code, and
                project materials are claimed as copyrighted work by the developer.
              </div>

              {syncError && (
                <div className="settings-note">
                  Last cloud check: {syncError}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  )
}
