import React from 'react'
import {
  convertCurrentPowerPointSlide,
  detectOfficeHost,
  insertPowerPointAtSelection,
  insertWordAtCursor,
  readPowerPointSelection,
  readWordSelection,
  readWordSelectionSnapshot,
  replaceWordCursorWord,
  replaceKnownPhrasesInPowerPointSelection,
  replaceKnownPhrasesInWordSelection,
  replacePowerPointSelection,
  replaceWordSelection,
  subscribeToDocumentSelectionChanged,
  undoLastWordAction,
  type MilAbbrOfficeHost,
  type WordSelectionKind,
  type OfficeConversionProgressHandler,
} from './officeBridge'
import type { ConversionMatch, ConversionRule } from './conversionEngine'

type UseOfficeSelectionOptions = {
  liveWatch?: boolean
}

export function useOfficeSelection(
  options: UseOfficeSelectionOptions = {},
) {
  const { liveWatch = false } = options

  const [host, setHost] = React.useState<MilAbbrOfficeHost>('Browser')
  const [selectedText, setSelectedText] = React.useState<string | null>(null)
  const [liveText, setLiveText] = React.useState('')
  const [selectionKind, setSelectionKind] =
    React.useState<WordSelectionKind>('none')
  const [ready, setReady] = React.useState(false)

  const selectedTextRef = React.useRef<string | null>(null)
  const liveTextRef = React.useRef('')
  const selectionKindRef =
    React.useRef<WordSelectionKind>('none')
  const refreshInFlightRef = React.useRef(false)

  const commitSelectionState = React.useCallback(
    (
      selected: string,
      live: string,
      kind: WordSelectionKind = selected
        ? 'selection'
        : 'none',
    ) => {
      if (selectedTextRef.current !== selected) {
        selectedTextRef.current = selected
        setSelectedText(selected)
      }

      if (liveTextRef.current !== live) {
        liveTextRef.current = live
        setLiveText(live)
      }

      if (selectionKindRef.current !== kind) {
        selectionKindRef.current = kind
        setSelectionKind(kind)
      }
    },
    [],
  )

  const commitSelectedText = React.useCallback(
    (text: string) => {
      commitSelectionState(text, text, text ? 'selection' : 'none')
    },
    [commitSelectionState],
  )

  const readSelectionState = React.useCallback(
    async (targetHost: MilAbbrOfficeHost = host) => {
      if (targetHost === 'Word') {
        return readWordSelectionSnapshot()
      }

      if (targetHost === 'PowerPoint') {
        const text = await readPowerPointSelection()

        return {
          selectedText: text,
          liveText: text,
          selectionKind: text
            ? ('selection' as const)
            : ('none' as const),
        }
      }

      return {
        selectedText: '',
        liveText: '',
        selectionKind: 'none' as const,
      }
    },
    [host],
  )

  const refreshSelection = React.useCallback(async () => {
    if (host !== 'Word' && host !== 'PowerPoint') return ''

    if (refreshInFlightRef.current) {
      return selectedTextRef.current ?? ''
    }

    refreshInFlightRef.current = true

    try {
      const snapshot = await readSelectionState(host)

      commitSelectionState(
        snapshot.selectedText,
        snapshot.liveText,
        snapshot.selectionKind,
      )

      return snapshot.selectedText
    } catch {
      return selectedTextRef.current ?? ''
    } finally {
      refreshInFlightRef.current = false
    }
  }, [
    host,
    readSelectionState,
    commitSelectionState,
  ])

  React.useEffect(() => {
    let alive = true
    let unsubscribe: () => void = () => {}

    const initialize = async () => {
      const detectedHost = await detectOfficeHost()

      if (!alive) return

      setHost(detectedHost)
      setReady(true)

      if (
        detectedHost !== 'Word' &&
        detectedHost !== 'PowerPoint'
      ) {
        return
      }

      try {
        const initialSnapshot =
          detectedHost === 'Word'
            ? await readWordSelectionSnapshot()
            : {
                selectedText: await readPowerPointSelection(),
                liveText: '',
                selectionKind: 'none' as WordSelectionKind,
              }

        if (detectedHost === 'PowerPoint') {
          initialSnapshot.liveText =
            initialSnapshot.selectedText
          initialSnapshot.selectionKind =
            initialSnapshot.selectedText
              ? 'selection'
              : 'none'
        }

        if (alive) {
          commitSelectionState(
            initialSnapshot.selectedText,
            initialSnapshot.liveText,
            initialSnapshot.selectionKind,
          )
        }
      } catch {
        // Keep the add-in usable if selection reading fails temporarily.
      }

      const onSelectionChanged = () => {
        const selectionPromise =
          detectedHost === 'Word'
            ? readWordSelectionSnapshot()
            : readPowerPointSelection().then((text) => ({
                selectedText: text,
                liveText: text,
                selectionKind: text
                  ? ('selection' as const)
                  : ('none' as const),
              }))

        void selectionPromise
          .then((snapshot) => {
            if (alive) {
              commitSelectionState(
                snapshot.selectedText,
                snapshot.liveText,
                snapshot.selectionKind,
              )
            }
          })
          .catch(() => undefined)
      }

      unsubscribe = subscribeToDocumentSelectionChanged(onSelectionChanged)
    }

    void initialize()

    return () => {
      alive = false
      unsubscribe()
    }
  }, [commitSelectionState])

  /**
   * Office's DocumentSelectionChanged event is not equally reliable on every
   * Word/PowerPoint for Mac build, especially for whole-shape and multi-shape
   * PowerPoint selections.
   *
   * While Live Suggestions is ON, use a lightweight polling fallback. It only
   * commits state when the selected text actually changes, so React does not
   * rerender continuously.
   */
  React.useEffect(() => {
    if (
      !liveWatch ||
      (host !== 'Word' && host !== 'PowerPoint')
    ) {
      return
    }

    let cancelled = false

    const tick = async () => {
      if (cancelled || refreshInFlightRef.current) return

      refreshInFlightRef.current = true

      try {
        const snapshot = await readSelectionState(host)

        if (!cancelled) {
          commitSelectionState(
            snapshot.selectedText,
            snapshot.liveText,
            snapshot.selectionKind,
          )
        }
      } catch {
        // Selection can be transient while the user clicks/drags in Office.
      } finally {
        refreshInFlightRef.current = false
      }
    }

    void tick()

    const interval = window.setInterval(() => {
      void tick()
    }, host === 'PowerPoint' ? 500 : 650)

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [
    liveWatch,
    host,
    readSelectionState,
    commitSelectionState,
  ])

  const replaceSelection = React.useCallback(
    async (text: string) => {
      if (host === 'Word') {
        if (selectionKindRef.current === 'cursorWord') {
          await replaceWordCursorWord(text)
        } else {
          await replaceWordSelection(text)
        }

        commitSelectedText('')
        return
      }

      if (host === 'PowerPoint') {
        await replacePowerPointSelection(text)
        commitSelectedText('')
        return
      }

      throw new Error(
        'Open Mil Abbr inside Microsoft Word or PowerPoint to convert selected text.',
      )
    },
    [host, commitSelectedText],
  )

  const replaceKnownPhrases = React.useCallback(
    async (
      matchedRules: ConversionRule[],
      matches: ConversionMatch[] = [],
      onProgress?: OfficeConversionProgressHandler,
    ) => {
      if (host === 'Word') {
        if (selectionKindRef.current === 'cursorWord') {
          const firstMatch = matches[0]

          if (!firstMatch) {
            return {
              count: 0,
              entryIds: [],
            }
          }

          await replaceWordCursorWord(firstMatch.target)
          commitSelectedText('')

          return {
            count: 1,
            entryIds: [firstMatch.entryId],
          }
        }

        const result =
          await replaceKnownPhrasesInWordSelection(
            matchedRules,
            matches,
            onProgress,
          )
        commitSelectedText('')
        return result
      }

      if (host === 'PowerPoint') {
        const result =
          await replaceKnownPhrasesInPowerPointSelection(
            matchedRules,
            matches,
            onProgress,
          )
        commitSelectedText('')
        return result
      }

      throw new Error(
        'Open Mil Abbr inside Microsoft Word or PowerPoint to convert selected text.',
      )
    },
    [host, commitSelectedText],
  )

  const undo = React.useCallback(async () => {
    if (host === 'Word') {
      const undone = await undoLastWordAction()

      if (undone) {
        try {
          const text = await readWordSelection()
          commitSelectedText(text)
        } catch {
          // Word may move the caret/selection while undo completes.
        }
      }

      return undone
    }

    if (host === 'PowerPoint') {
      throw new Error(
        'PowerPoint Office.js does not expose a programmatic native Undo command. Use Command+Z for the last PowerPoint action.',
      )
    }

    throw new Error(
      'Open Mil Abbr inside Microsoft Word or PowerPoint to use Undo.',
    )
  }, [host, commitSelectedText])

  const insertAtCursor = React.useCallback(
    async (text: string) => {
      if (host === 'Word') {
        await insertWordAtCursor(text)
        commitSelectedText('')
        return
      }

      if (host === 'PowerPoint') {
        await insertPowerPointAtSelection(text)
        commitSelectedText('')
        return
      }

      throw new Error(
        'Open Mil Abbr inside Microsoft Word or PowerPoint to insert text.',
      )
    },
    [host, commitSelectedText],
  )

  const convertCurrentSlide = React.useCallback(
    async (
      rules: ConversionRule[],
      onProgress?: OfficeConversionProgressHandler,
    ) => {
      if (host !== 'PowerPoint') {
        throw new Error(
          'Current-slide conversion is available in Microsoft PowerPoint.',
        )
      }

      const result = await convertCurrentPowerPointSlide(rules, onProgress)

      try {
        const text = await readPowerPointSelection()
        commitSelectedText(text)
      } catch {
        // The slide conversion can succeed even if selection refresh is
        // temporarily unavailable.
      }

      return result
    },
    [host, commitSelectedText],
  )

  return {
    host,
    ready,
    selectedText,
    liveText,
    selectionKind,
    refreshSelection,
    replaceSelection,
    replaceKnownPhrases,
    undo,
    insertAtCursor,
    convertCurrentSlide,
  }
}
