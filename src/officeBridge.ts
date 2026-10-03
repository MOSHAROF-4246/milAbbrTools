/// <reference types="office-js" />

import {
  convertTextByRules,
  type ConversionMatch,
  type ConversionRule,
} from './conversionEngine'

export type MilAbbrOfficeHost =
  | 'Word'
  | 'PowerPoint'
  | 'Excel'
  | 'Other Office'
  | 'Browser'

export type OfficePhraseConversionResult = {
  count: number
  entryIds: number[]
}

export type WordPhraseConversionResult = OfficePhraseConversionResult

export type PowerPointSlideConversionResult = OfficePhraseConversionResult & {
  textShapes: number
  skippedGroups: number
  skippedTables: number
}

export type OfficeConversionProgress = {
  completed: number
  total: number
  phase:
    | 'preparing'
    | 'searching'
    | 'formatting'
    | 'replacing'
    | 'finalizing'
  label?: string
  percent?: number
  elapsedSeconds?: number
  etaSeconds?: number
}

export type OfficeConversionProgressHandler = (
  progress: OfficeConversionProgress,
) => void

type FontSnapshot = {
  name?: string
  size?: number
  bold?: boolean
  italic?: boolean
  underline?: Word.UnderlineType | string
  color?: string
  highlightColor?: string | null
  strikeThrough?: boolean
  subscript?: boolean
  superscript?: boolean
}

const FONT_LOAD =
  'name,size,bold,italic,underline,color,highlightColor,strikeThrough,subscript,superscript'

function hasOfficeRuntime() {
  return typeof Office !== 'undefined'
}

function captureUniformFont(font: Word.Font): FontSnapshot {
  const snapshot: FontSnapshot = {}

  if (typeof font.name === 'string' && font.name.trim()) {
    snapshot.name = font.name
  }

  if (typeof font.size === 'number' && Number.isFinite(font.size) && font.size > 0) {
    snapshot.size = font.size
  }

  if (typeof font.bold === 'boolean') {
    snapshot.bold = font.bold
  }

  if (typeof font.italic === 'boolean') {
    snapshot.italic = font.italic
  }

  if (
    font.underline &&
    String(font.underline).toLowerCase() !== 'mixed'
  ) {
    snapshot.underline = font.underline
  }

  if (typeof font.color === 'string' && font.color.trim()) {
    snapshot.color = font.color
  }

  // Word returns "" for a mixed highlight. Do not apply a mixed value.
  if (font.highlightColor === null) {
    snapshot.highlightColor = null
  } else if (
    typeof font.highlightColor === 'string' &&
    font.highlightColor.trim()
  ) {
    snapshot.highlightColor = font.highlightColor
  }

  if (typeof font.strikeThrough === 'boolean') {
    snapshot.strikeThrough = font.strikeThrough
  }

  if (typeof font.subscript === 'boolean') {
    snapshot.subscript = font.subscript
  }

  if (typeof font.superscript === 'boolean') {
    snapshot.superscript = font.superscript
  }

  return snapshot
}

function applyFontSnapshot(font: Word.Font, snapshot: FontSnapshot) {
  // Font.set accepts a property bag. `highlightColor: null` is supported by
  // Word at runtime for removing highlighting, although older Office typings
  // can be narrower, so use the runtime setter through a small cast.
  ;(font as unknown as { set: (value: FontSnapshot) => void }).set(snapshot)
}

export async function detectOfficeHost(
  timeoutMs = 1600,
): Promise<MilAbbrOfficeHost> {
  if (!hasOfficeRuntime()) return 'Browser'

  try {
    const readyInfo = await Promise.race([
      Office.onReady(),
      new Promise<null>((resolve) =>
        window.setTimeout(() => resolve(null), timeoutMs),
      ),
    ])

    if (!readyInfo?.host) return 'Browser'

    switch (readyInfo.host) {
      case Office.HostType.Word:
        return 'Word'
      case Office.HostType.PowerPoint:
        return 'PowerPoint'
      case Office.HostType.Excel:
        return 'Excel'
      default:
        return 'Other Office'
    }
  } catch {
    return 'Browser'
  }
}

function hasPowerPointApi(minVersion = '1.5') {
  return (
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported(
      'PowerPointApi',
      minVersion,
    ) === true
  )
}

function getPowerPointRuntime(): any {
  return (globalThis as any).PowerPoint
}


type NativePowerPointSelectionMode =
  | 'highlight'
  | 'cursorWord'
  | 'shape'
  | 'none'

type NativePowerPointSelectionSnapshot = {
  ok: boolean
  mode: NativePowerPointSelectionMode
  text: string
  shapeCount?: number
  error?: string
}

type NativePowerPointReplacement = {
  start: number
  end: number
  target: string
  matchedText: string
}

let nativePowerPointSelectionCache:
  | NativePowerPointSelectionSnapshot
  | null = null
let nativePowerPointSelectionCacheAt = 0
let nativePowerPointSelectionInFlight:
  | Promise<NativePowerPointSelectionSnapshot | null>
  | null = null

function canUseWindowsPowerPointNativeBridge() {
  if (typeof window === 'undefined') return false

  const isWindows =
    /Windows/i.test(window.navigator?.userAgent ?? '') ||
    /Win/i.test(window.navigator?.platform ?? '')

  const isLocalRuntime =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'

  return isWindows && isLocalRuntime
}

async function readNativePowerPointSelection(
  force = false,
): Promise<NativePowerPointSelectionSnapshot | null> {
  if (!canUseWindowsPowerPointNativeBridge()) {
    return null
  }

  const now = Date.now()

  // Live Suggestions polls frequently. The native bridge is persistent, but
  // a short cache keeps COM traffic low while still feeling immediate.
  if (
    !force &&
    nativePowerPointSelectionCache &&
    now - nativePowerPointSelectionCacheAt < 180
  ) {
    return nativePowerPointSelectionCache
  }

  if (!force && nativePowerPointSelectionInFlight) {
    return nativePowerPointSelectionInFlight
  }

  const task = (async () => {
    try {
      const response = await fetch(
        '/native/powerpoint-selection',
        {
          method: 'GET',
          cache: 'no-store',
        },
      )

      const data =
        (await response.json()) as NativePowerPointSelectionSnapshot

      if (!response.ok || data.ok !== true) {
        return null
      }

      const snapshot: NativePowerPointSelectionSnapshot = {
        ok: true,
        mode:
          data.mode === 'highlight' ||
          data.mode === 'cursorWord' ||
          data.mode === 'shape'
            ? data.mode
            : 'none',
        text: String(data.text ?? ''),
        shapeCount: Number(data.shapeCount ?? 0),
      }

      nativePowerPointSelectionCache = snapshot
      nativePowerPointSelectionCacheAt = Date.now()

      return snapshot
    } catch {
      return null
    }
  })()

  nativePowerPointSelectionInFlight = task

  try {
    return await task
  } finally {
    nativePowerPointSelectionInFlight = null
  }
}

async function replaceNativePowerPointRanges(
  snapshot: NativePowerPointSelectionSnapshot,
  replacements: NativePowerPointReplacement[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<void> {
  if (!replacements.length) return

  onProgress?.({
    completed: 0,
    total: Math.max(replacements.length + 1, 1),
    phase: 'preparing',
    label:
      snapshot.mode === 'cursorWord'
        ? 'Reading word at PowerPoint cursor point'
        : snapshot.mode === 'shape'
          ? 'Reading selected PowerPoint shape'
          : 'Reading PowerPoint selection',
    percent: 5,
    elapsedSeconds: 0,
  })

  const response = await fetch(
    '/native/powerpoint-replace',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        mode: snapshot.mode,
        expectedText: snapshot.text,
        replacements,
      }),
    },
  )

  const data = (await response.json()) as {
    ok?: boolean
    count?: number
    error?: string
  }

  if (!response.ok || data.ok !== true) {
    throw new Error(
      data.error ||
        'PowerPoint native compatibility conversion failed.',
    )
  }

  nativePowerPointSelectionCache = null
  nativePowerPointSelectionCacheAt = 0

  onProgress?.({
    completed: Math.max(replacements.length + 1, 1),
    total: Math.max(replacements.length + 1, 1),
    phase: 'finalizing',
    label: 'PowerPoint conversion complete',
    percent: 100,
    elapsedSeconds: 0,
    etaSeconds: 0,
  })
}

async function replaceNativePowerPointMatches(
  snapshot: NativePowerPointSelectionSnapshot,
  matches: ConversionMatch[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<OfficePhraseConversionResult> {
  if (!matches.length) {
    return {
      count: 0,
      entryIds: [],
    }
  }

  await replaceNativePowerPointRanges(
    snapshot,
    matches.map((match) => ({
      start: match.start,
      end: match.end,
      target: match.target,
      matchedText: match.matchedText,
    })),
    onProgress,
  )

  return {
    count: matches.length,
    entryIds: Array.from(
      new Set(matches.map((match) => match.entryId)),
    ),
  }
}

type PowerPointSelectedShapeText = {
  index: number
  text: string
}

type PowerPointShapeSelectionSnapshot = {
  selectedShapeCount: number
  textItems: PowerPointSelectedShapeText[]
}

async function readSelectedPowerPointShapeSnapshot(): Promise<
  PowerPointShapeSelectionSnapshot
> {
  const ppt = getPowerPointRuntime()

  if (!ppt || !hasPowerPointApi('1.5')) {
    return {
      selectedShapeCount: 0,
      textItems: [],
    }
  }

  return ppt.run(async (context: any) => {
    const shapes = context.presentation.getSelectedShapes()
    const shapeCount = shapes.getCount()

    await context.sync()

    const selectedShapeCount = Number(shapeCount.value) || 0

    if (!selectedShapeCount) {
      return {
        selectedShapeCount: 0,
        textItems: [],
      }
    }

    const jobs: Array<{
      index: number
      textFrame: any
    }> = []

    for (let index = 0; index < selectedShapeCount; index += 1) {
      const shape = shapes.getItemAt(index)
      const textFrame = shape.textFrame

      textFrame.load('hasText')

      jobs.push({
        index,
        textFrame,
      })
    }

    await context.sync()

    const textJobs: Array<{
      index: number
      textRange: any
    }> = []

    for (const job of jobs) {
      if (job.textFrame.hasText !== true) continue

      const textRange = job.textFrame.textRange
      textRange.load('text')

      textJobs.push({
        index: job.index,
        textRange,
      })
    }

    if (!textJobs.length) {
      return {
        selectedShapeCount,
        textItems: [],
      }
    }

    await context.sync()

    return {
      selectedShapeCount,
      textItems: textJobs
        .map((job) => ({
          index: job.index,
          text: String(job.textRange.text ?? ''),
        }))
        .filter((item) => item.text.trim().length > 0),
    }
  })
}


export async function readPowerPointSelection(): Promise<string> {
  const ppt = getPowerPointRuntime()

  if (ppt && hasPowerPointApi('1.5')) {
    /**
     * First inspect the selected shapes.
     *
     * PowerPoint can retain an old text-edit selection internally even after
     * the user switches to selecting several whole shapes. If we ask
     * getSelectedTextRange() first, that stale text range can leak into the
     * task pane.
     *
     * Therefore:
     * - 2+ selected shapes => shape-selection mode wins immediately.
     * - 1 selected shape   => prefer a real selected TextRange if one exists;
     *                         otherwise use the whole shape text.
     */
    let shapeSnapshot: PowerPointShapeSelectionSnapshot = {
      selectedShapeCount: 0,
      textItems: [],
    }

    try {
      shapeSnapshot = await readSelectedPowerPointShapeSnapshot()

      if (shapeSnapshot.selectedShapeCount > 1) {
        return shapeSnapshot.textItems
          .map((item) => item.text)
          .join('\n\n')
      }
    } catch {
      // Continue with text-range detection.
    }

    // Character/text selection inside one shape.
    try {
      const selectedText = await ppt.run(async (context: any) => {
        const textRange =
          context.presentation.getSelectedTextRange()

        textRange.load('text')
        await context.sync()

        return String(textRange.text ?? '')
      })

      if (selectedText.trim()) {
        return selectedText
      }
    } catch {
      // No active selected text range.
    }

    // One whole text-bearing shape selected.
    if (shapeSnapshot.textItems.length) {
      return shapeSnapshot.textItems
        .map((item) => item.text)
        .join('\n\n')
    }

    // Snapshot may have failed earlier; make one final shape attempt.
    try {
      const retry = await readSelectedPowerPointShapeSnapshot()

      if (retry.textItems.length) {
        return retry.textItems
          .map((item) => item.text)
          .join('\n\n')
      }
    } catch {
      // Fall through to the common Office API.
    }
  }

  if (
    typeof Office === 'undefined' ||
    !Office.context?.document
  ) {
    return ''
  }

  // Office 2021 exposes highlighted PowerPoint text through the Common
  // Selection API, but it returns an empty string for a cursor point or a
  // whole-shape selection. Try the Common API first, then use the local
  // Windows COM bridge for those two missing selection modes.
  let commonSelection = ''

  try {
    commonSelection = await readCommonOfficeSelectedText()

    if (commonSelection.trim()) {
      return commonSelection
    }
  } catch {
    // Continue to the local Windows bridge.
  }

  const nativeSelection =
    await readNativePowerPointSelection()

  if (
    nativeSelection?.ok &&
    nativeSelection.text.trim()
  ) {
    return nativeSelection.text
  }

  return commonSelection
}

async function readCommonOfficeSelectedText(): Promise<string> {
  if (
    typeof Office === 'undefined' ||
    !Office.context?.document
  ) {
    throw new Error('PowerPoint is not available.')
  }

  return new Promise<string>((resolve, reject) => {
    Office.context.document.getSelectedDataAsync(
      Office.CoercionType.Text,
      {
        valueFormat: Office.ValueFormat.Unformatted,
        filterType: Office.FilterType.All,
      },
      (result) => {
        if (result.status === Office.AsyncResultStatus.Failed) {
          reject(
            new Error(
              result.error?.message ||
                'Could not read the PowerPoint selection.',
            ),
          )
          return
        }

        resolve(String(result.value ?? ''))
      },
    )
  })
}

async function writeCommonOfficeSelectedText(
  text: string,
): Promise<void> {
  if (
    typeof Office === 'undefined' ||
    !Office.context?.document
  ) {
    throw new Error('PowerPoint is not available.')
  }

  await new Promise<void>((resolve, reject) => {
    Office.context.document.setSelectedDataAsync(
      text,
      {
        coercionType: Office.CoercionType.Text,
      },
      (result) => {
        if (result.status === Office.AsyncResultStatus.Failed) {
          reject(
            new Error(
              result.error?.message ||
                'PowerPoint could not replace the selected text.',
            ),
          )
          return
        }

        resolve()
      },
    )
  })
}

async function replaceKnownPhrasesInLegacyPowerPointSelection(
  matchedRules: ConversionRule[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<OfficePhraseConversionResult> {
  const selectedText = await readCommonOfficeSelectedText()

  if (!selectedText.trim()) {
    throw new Error(
      'Select text inside a PowerPoint text box before converting.',
    )
  }

  const result = convertTextByRules(selectedText, matchedRules)

  if (!result.count) {
    return { count: 0, entryIds: [] }
  }

  onProgress?.({
    completed: 0,
    total: 2,
    phase: 'preparing',
    label: 'Preparing PowerPoint compatibility conversion',
    percent: 10,
    elapsedSeconds: 0,
  })

  await writeCommonOfficeSelectedText(result.text)

  onProgress?.({
    completed: 2,
    total: 2,
    phase: 'finalizing',
    label: 'PowerPoint compatibility conversion complete',
    percent: 100,
    elapsedSeconds: 0,
    etaSeconds: 0,
  })

  return {
    count: result.count,
    entryIds: result.entryIds,
  }
}

type PowerPointFontSnapshot = {
  name?: string
  size?: number
  bold?: boolean
  italic?: boolean
  color?: string
  underline?: string
  strikethrough?: boolean
  subscript?: boolean
  superscript?: boolean
  allCaps?: boolean
  smallCaps?: boolean
  doubleStrikethrough?: boolean
}

const POWERPOINT_FONT_BASE_LOAD =
  'name,size,bold,italic,color,underline'

const POWERPOINT_FONT_EXTENDED_LOAD =
  'strikethrough,subscript,superscript,allCaps,smallCaps,doubleStrikethrough'

function supportsPowerPointExtendedFont() {
  // These ShapeFont properties are PowerPointApi 1.8.
  return hasPowerPointApi('1.8')
}

function loadPowerPointFont(font: any, includeExtended: boolean) {
  font.load(POWERPOINT_FONT_BASE_LOAD)

  if (includeExtended) {
    font.load(POWERPOINT_FONT_EXTENDED_LOAD)
  }
}

function capturePowerPointFont(
  font: any,
  includeExtended: boolean,
): PowerPointFontSnapshot {
  const snapshot: PowerPointFontSnapshot = {}

  if (typeof font.name === 'string' && font.name.trim()) {
    snapshot.name = font.name
  }

  if (
    typeof font.size === 'number' &&
    Number.isFinite(font.size) &&
    font.size > 0
  ) {
    snapshot.size = font.size
  }

  if (typeof font.bold === 'boolean') {
    snapshot.bold = font.bold
  }

  if (typeof font.italic === 'boolean') {
    snapshot.italic = font.italic
  }

  if (typeof font.color === 'string' && font.color.trim()) {
    snapshot.color = font.color
  }

  // PowerPoint underline is a style enum/string, not a boolean.
  if (
    typeof font.underline === 'string' &&
    font.underline.trim()
  ) {
    snapshot.underline = font.underline
  }

  if (includeExtended) {
    for (const property of [
      'strikethrough',
      'subscript',
      'superscript',
      'allCaps',
      'smallCaps',
      'doubleStrikethrough',
    ] as const) {
      if (typeof font[property] === 'boolean') {
        snapshot[property] = font[property]
      }
    }
  }

  return snapshot
}

function applyPowerPointFont(
  font: any,
  snapshot: PowerPointFontSnapshot,
  includeExtended: boolean,
) {
  const baseKeys: Array<keyof PowerPointFontSnapshot> = [
    'name',
    'size',
    'bold',
    'italic',
    'color',
    'underline',
  ]

  for (const key of baseKeys) {
    const value = snapshot[key]
    if (value === undefined) continue

    try {
      font[key] = value
    } catch {
      // Ignore a formatting property that a specific PowerPoint build
      // cannot write. Text conversion itself should still continue.
    }
  }

  if (!includeExtended) return

  const extendedKeys: Array<keyof PowerPointFontSnapshot> = [
    'strikethrough',
    'subscript',
    'superscript',
    'allCaps',
    'smallCaps',
    'doubleStrikethrough',
  ]

  for (const key of extendedKeys) {
    const value = snapshot[key]
    if (value === undefined) continue

    try {
      font[key] = value
    } catch {
      // Same compatibility rule as above.
    }
  }
}

function normalizePowerPointMatch(value: string) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase()
}


type PowerPointReplacementProgress = {
  completed: number
  converted: number
  totalMatches: number
  emit: (
    phase: OfficeConversionProgress['phase'],
    completed: number,
    label?: string,
    forcePercent?: number,
  ) => void
}

async function replacePowerPointMatchesInTextRange(
  context: any,
  parentRange: any,
  matches: ConversionMatch[],
  includeExtendedFont: boolean,
  progress?: PowerPointReplacementProgress,
): Promise<{
  count: number
  entryIds: number[]
}> {
  /**
   * TOP -> BOTTOM visual conversion
   * --------------------------------
   * PowerPoint substring locations are numeric offsets. Replacing text near
   * the top can change every offset below it, which is why the previous safe
   * engine worked from the end of the text backwards.
   *
   * To keep safety AND make the visible direction top -> bottom:
   *
   * 1. sort matches by original position TOP -> BOTTOM;
   * 2. take a small top-most batch;
   * 3. adjust that batch by the cumulative length change from earlier batches;
   * 4. inside ONLY that batch, replace END -> START;
   * 5. update the cumulative delta;
   * 6. move to the next lower batch.
   *
   * So the document visibly advances downward while offsets remain valid.
   */
  const topDown = [...matches].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start
    return (b.end - b.start) - (a.end - a.start)
  })

  let count = 0
  let cumulativeDelta = 0
  const entryIds = new Set<number>()

  // Eight keeps the direction visually obvious while retaining most of the
  // Step 23.1.3 batching speed.
  const batchSize = 8

  for (
    let batchStart = 0;
    batchStart < topDown.length;
    batchStart += batchSize
  ) {
    const sourceBatch = topDown.slice(
      batchStart,
      batchStart + batchSize,
    )

    /**
     * Previous batches were all ABOVE this one, so every source position in
     * the current batch shifts by the same cumulative delta.
     *
     * Within this batch we still create/replace ranges from END -> START.
     */
    const batchMatches = sourceBatch
      .map((match) => ({
        ...match,
        start: match.start + cumulativeDelta,
        end: match.end + cumulativeDelta,
      }))
      .sort((a, b) => {
        if (b.start !== a.start) {
          return b.start - a.start
        }

        return (
          (b.end - b.start) -
          (a.end - a.start)
        )
      })

    const prepared: Array<{
      match: ConversionMatch
      range: any
      formatting?: PowerPointFontSnapshot
    }> = []

    for (const match of batchMatches) {
      const length = Math.max(
        0,
        match.end - match.start,
      )
      if (length <= 0) continue

      const range = parentRange.getSubstring(
        match.start,
        length,
      )

      range.load('text')
      loadPowerPointFont(
        range.font,
        includeExtendedFont,
      )

      prepared.push({
        match,
        range,
      })
    }

    if (!prepared.length) continue

    await context.sync()

    for (const item of prepared) {
      const actual = normalizePowerPointMatch(
        item.range.text,
      )
      const expected = normalizePowerPointMatch(
        item.match.matchedText,
      )

      if (actual !== expected) {
        throw new Error(
          `PowerPoint text changed before conversion. Expected “${item.match.matchedText}” but found “${item.range.text}”. Reselect and try again.`,
        )
      }

      item.formatting = capturePowerPointFont(
        item.range.font,
        includeExtendedFont,
      )
    }

    if (progress) {
      progress.completed += prepared.length
      progress.emit(
        'formatting',
        progress.completed,
        `Formatting cached · ${progress.converted}/${progress.totalMatches} converted`,
      )
    }

    for (const item of prepared) {
      item.range.text = item.match.target

      if (item.formatting) {
        applyPowerPointFont(
          item.range.font,
          item.formatting,
          includeExtendedFont,
        )
      }
    }

    await context.sync()

    /**
     * Calculate how much this TOP batch changed the parent range length.
     * The next lower batch is shifted by this exact amount.
     */
    const batchDelta = sourceBatch.reduce(
      (delta, match) =>
        delta +
        match.target.length -
        (match.end - match.start),
      0,
    )

    cumulativeDelta += batchDelta

    for (const item of prepared) {
      count += 1
      entryIds.add(item.match.entryId)
    }

    if (progress) {
      progress.converted += prepared.length
      progress.completed += prepared.length

      progress.emit(
        'replacing',
        progress.completed,
        `Converting top to bottom · ${progress.converted}/${progress.totalMatches}`,
      )
    }

    await new Promise<void>((resolve) =>
      window.setTimeout(resolve, 0),
    )
  }

  return {
    count,
    entryIds: Array.from(entryIds),
  }
}

async function replaceKnownPhrasesInSelectedPowerPointShapes(
  matchedRules: ConversionRule[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<OfficePhraseConversionResult> {
  const ppt = getPowerPointRuntime()

  if (!ppt || !hasPowerPointApi('1.5')) {
    return { count: 0, entryIds: [] }
  }

  const includeExtendedFont = supportsPowerPointExtendedFont()

  onProgress?.({
    completed: 0,
    total: 1,
    phase: 'preparing',
    label: 'Reading selected PowerPoint shapes',
    percent: 2,
    elapsedSeconds: 0,
  })

  return ppt.run(async (context: any) => {
    const shapes = context.presentation.getSelectedShapes()
    const shapeCount = shapes.getCount()

    await context.sync()

    if (!shapeCount.value) {
      return { count: 0, entryIds: [] }
    }

    const jobs: Array<{
      index: number
      textFrame: any
    }> = []

    for (let index = 0; index < shapeCount.value; index += 1) {
      const shape = shapes.getItemAt(index)
      const textFrame = shape.textFrame
      textFrame.load('hasText')

      jobs.push({
        index,
        textFrame,
      })
    }

    await context.sync()

    const textJobs: Array<{
      index: number
      textRange: any
    }> = []

    for (const job of jobs) {
      if (job.textFrame.hasText !== true) continue

      const textRange = job.textFrame.textRange
      textRange.load('text')

      textJobs.push({
        index: job.index,
        textRange,
      })
    }

    if (!textJobs.length) {
      return { count: 0, entryIds: [] }
    }

    await context.sync()

    const conversionJobs: Array<{
      textRange: any
      matches: ConversionMatch[]
    }> = []

    let totalMatches = 0

    // Analyse all selected shapes first. This gives the progress bar a real
    // total before any PowerPoint text is changed.
    for (const job of textJobs) {
      const shapeText = String(job.textRange.text ?? '')
      if (!shapeText.trim()) continue

      const analysis = convertTextByRules(
        shapeText,
        matchedRules,
      )

      if (!analysis.count) continue

      conversionJobs.push({
        textRange: job.textRange,
        matches: analysis.matches,
      })

      totalMatches += analysis.matches.length
    }

    if (!totalMatches) {
      return { count: 0, entryIds: [] }
    }

    const totalWork = totalMatches * 2 + 1
    const emit = createOfficeProgressEmitter(
      onProgress,
      totalWork,
    )

    const progress: PowerPointReplacementProgress = {
      completed: 0,
      converted: 0,
      totalMatches,
      emit,
    }

    emit(
      'preparing',
      0,
      `Preparing ${totalMatches} PowerPoint replacement${
        totalMatches === 1 ? '' : 's'
      }`,
      3,
    )

    let totalCount = 0
    const totalEntryIds = new Set<number>()

    for (const job of conversionJobs) {
      const result = await replacePowerPointMatchesInTextRange(
        context,
        job.textRange,
        job.matches,
        includeExtendedFont,
        progress,
      )

      totalCount += result.count

      for (const entryId of result.entryIds) {
        totalEntryIds.add(entryId)
      }
    }

    emit(
      'finalizing',
      totalWork,
      'Finishing PowerPoint conversion',
      100,
    )

    return {
      count: totalCount,
      entryIds: Array.from(totalEntryIds),
    }
  })
}

/**
 * PowerPoint formatting-safe conversion.
 *
 * PowerPointApi 1.5 lets us get the exact selected TextRange. Each detected
 * child range is replaced from END -> START so earlier match offsets remain
 * valid even when abbreviations change the text length.
 *
 * Uniform font properties on each matched range are restored after replacing
 * the text. Paragraph/shape structure is not rewritten.
 */
export async function replaceKnownPhrasesInPowerPointSelection(
  matchedRules: ConversionRule[],
  matches: ConversionMatch[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<OfficePhraseConversionResult> {
  const ppt = getPowerPointRuntime()

  if (!ppt || !hasPowerPointApi('1.5')) {
    /**
     * Office 2021 compatibility
     * -------------------------
     * PowerPointApi 1.5 selection APIs are unavailable on this Office line.
     * The local Windows runtime therefore bridges to PowerPoint's native COM
     * Selection object. That gives us:
     *
     * - highlighted text;
     * - the word under the cursor point;
     * - one or many selected text-bearing shapes.
     *
     * The bridge replaces only the detected match ranges, from bottom to top,
     * so surrounding shape text and formatting stay intact as far as the
     * native PowerPoint text model permits.
     */
    const nativeSelection =
      await readNativePowerPointSelection(true)

    if (
      nativeSelection?.ok &&
      nativeSelection.text.trim()
    ) {
      const analysis = convertTextByRules(
        nativeSelection.text,
        matchedRules,
      )

      if (!analysis.count) {
        return {
          count: 0,
          entryIds: [],
        }
      }

      return replaceNativePowerPointMatches(
        nativeSelection,
        analysis.matches,
        onProgress,
      )
    }

    // Keep the Step 26B.4 Common API path as a final fallback for unusual
    // Office builds where the native bridge cannot acquire PowerPoint.
    return replaceKnownPhrasesInLegacyPowerPointSelection(
      matchedRules,
      onProgress,
    )
  }

  const includeExtendedFont = supportsPowerPointExtendedFont()

  // A. Character selection inside a text box / shape.
  if (matches.length) {
    try {
      return await ppt.run(async (context: any) => {
        const selection = context.presentation.getSelectedTextRange()
        selection.load('text')

        onProgress?.({
          completed: 0,
          total: Math.max(matches.length * 2 + 1, 1),
          phase: 'preparing',
          label: 'Reading PowerPoint selection',
          percent: 2,
          elapsedSeconds: 0,
        })

        await context.sync()

        if (!String(selection.text ?? '').trim()) {
          throw new Error('No selected text range.')
        }

        const totalWork = matches.length * 2 + 1
        const emit = createOfficeProgressEmitter(
          onProgress,
          totalWork,
        )

        const progress: PowerPointReplacementProgress = {
          completed: 0,
          converted: 0,
          totalMatches: matches.length,
          emit,
        }

        emit(
          'preparing',
          0,
          `Preparing ${matches.length} PowerPoint replacement${
            matches.length === 1 ? '' : 's'
          }`,
          3,
        )

        const result = await replacePowerPointMatchesInTextRange(
          context,
          selection,
          matches,
          includeExtendedFont,
          progress,
        )

        emit(
          'finalizing',
          totalWork,
          'Finishing PowerPoint conversion',
          100,
        )

        return result
      })
    } catch {
      // Selecting a whole shape does not create a selected TextRange.
      // Continue with the selected-shapes route below.
    }
  }

  // B. One or many whole shapes selected.
  const shapeResult =
    await replaceKnownPhrasesInSelectedPowerPointShapes(
      matchedRules,
      onProgress,
    )

  if (shapeResult.count > 0) {
    return shapeResult
  }

  return { count: 0, entryIds: [] }
}

function getPowerPointShapeType(value: unknown) {
  return String(value ?? '').toLocaleLowerCase()
}

async function getPowerPointTextFrameOrNull(
  context: any,
  shape: any,
): Promise<any | null> {
  try {
    if (typeof shape.getTextFrameOrNullObject === 'function') {
      const frame = shape.getTextFrameOrNullObject()
      frame.load('isNullObject,hasText')
      await context.sync()

      if (frame.isNullObject || frame.hasText !== true) {
        return null
      }

      return frame
    }

    const frame = shape.textFrame
    frame.load('hasText')
    await context.sync()

    return frame.hasText === true ? frame : null
  } catch {
    return null
  }
}

async function convertPowerPointTextShape(
  context: any,
  shape: any,
  rules: ConversionRule[],
  includeExtendedFont: boolean,
): Promise<OfficePhraseConversionResult> {
  const frame = await getPowerPointTextFrameOrNull(context, shape)

  if (!frame) {
    return { count: 0, entryIds: [] }
  }

  const range = frame.textRange
  range.load('text')
  await context.sync()

  const text = String(range.text ?? '')
  if (!text.trim()) {
    return { count: 0, entryIds: [] }
  }

  const analysis = convertTextByRules(text, rules)

  if (!analysis.count) {
    return { count: 0, entryIds: [] }
  }

  return replacePowerPointMatchesInTextRange(
    context,
    range,
    analysis.matches,
    includeExtendedFont,
  )
}

async function convertPowerPointGroupShape(
  context: any,
  shape: any,
  rules: ConversionRule[],
  includeExtendedFont: boolean,
): Promise<{
  result: OfficePhraseConversionResult
  textShapes: number
  skippedTables: number
}> {
  if (!hasPowerPointApi('1.8')) {
    return {
      result: { count: 0, entryIds: [] },
      textShapes: 0,
      skippedTables: 0,
    }
  }

  const groupShapes = shape.group.shapes
  groupShapes.load('items/id,items/type')
  await context.sync()

  let count = 0
  let textShapes = 0
  let skippedTables = 0
  const entryIds = new Set<number>()

  for (const child of groupShapes.items ?? []) {
    const type = getPowerPointShapeType(child.type)

    if (type.includes('group')) {
      const nested = await convertPowerPointGroupShape(
        context,
        child,
        rules,
        includeExtendedFont,
      )

      count += nested.result.count
      textShapes += nested.textShapes
      skippedTables += nested.skippedTables

      for (const id of nested.result.entryIds) entryIds.add(id)
      continue
    }

    if (type.includes('table')) {
      // PowerPoint tables are API 1.8, but preserving arbitrary mixed cell
      // text formatting safely requires newer text-run support. Do not flatten
      // a user's table just to gain conversion coverage.
      skippedTables += 1
      continue
    }

    const result = await convertPowerPointTextShape(
      context,
      child,
      rules,
      includeExtendedFont,
    )

    if (result.count > 0) textShapes += 1
    count += result.count
    for (const id of result.entryIds) entryIds.add(id)
  }

  return {
    result: {
      count,
      entryIds: Array.from(entryIds),
    },
    textShapes,
    skippedTables,
  }
}

/**
 * Converts every supported text-bearing shape on the active/selected slide.
 *
 * PowerPointApi 1.5 is enough for normal text shapes.
 * Group traversal is enabled only on PowerPointApi 1.8+.
 * Tables are deliberately skipped here rather than flattening mixed cell
 * formatting on older PowerPoint table APIs.
 */
export async function convertCurrentPowerPointSlide(
  rules: ConversionRule[],
  onProgress?: OfficeConversionProgressHandler,
): Promise<PowerPointSlideConversionResult> {
  const ppt = getPowerPointRuntime()

  if (!ppt || !hasPowerPointApi('1.5')) {
    throw new Error(
      'Current-slide conversion requires PowerPointApi 1.5 or later.',
    )
  }

  if (!rules.length) {
    return {
      count: 0,
      entryIds: [],
      textShapes: 0,
      skippedGroups: 0,
      skippedTables: 0,
    }
  }

  const includeExtendedFont = supportsPowerPointExtendedFont()

  return ppt.run(async (context: any) => {
    const slides = context.presentation.getSelectedSlides()
    const slideCount = slides.getCount()

    await context.sync()

    if (!slideCount.value) {
      throw new Error('Select a slide in PowerPoint first.')
    }

    const slide = slides.getItemAt(0)
    const shapes = slide.shapes

    shapes.load('items/id,items/type')
    await context.sync()

    let count = 0
    let textShapes = 0
    let skippedGroups = 0
    let skippedTables = 0
    const entryIds = new Set<number>()

    const slideShapes = shapes.items ?? []
    const totalShapes = slideShapes.length

    onProgress?.({
      completed: 0,
      total: totalShapes,
      phase: 'preparing',
      label: 'Preparing slide',
    })

    let shapeIndex = 0

    for (const shape of slideShapes) {
      const type = getPowerPointShapeType(shape.type)

      onProgress?.({
        completed: shapeIndex,
        total: totalShapes,
        phase: 'searching',
        label: 'Scanning shapes',
      })

      if (type.includes('group')) {
        if (!hasPowerPointApi('1.8')) {
          skippedGroups += 1
          shapeIndex += 1
          continue
        }

        const grouped = await convertPowerPointGroupShape(
          context,
          shape,
          rules,
          includeExtendedFont,
        )

        count += grouped.result.count
        textShapes += grouped.textShapes
        skippedTables += grouped.skippedTables

        for (const id of grouped.result.entryIds) entryIds.add(id)
        shapeIndex += 1
        continue
      }

      if (type.includes('table')) {
        skippedTables += 1
        shapeIndex += 1
        continue
      }

      const result = await convertPowerPointTextShape(
        context,
        shape,
        rules,
        includeExtendedFont,
      )

      if (result.count > 0) textShapes += 1
      count += result.count

      for (const id of result.entryIds) entryIds.add(id)
      shapeIndex += 1
    }

    onProgress?.({
      completed: totalShapes,
      total: totalShapes,
      phase: 'finalizing',
      label: 'Finishing slide',
    })

    return {
      count,
      entryIds: Array.from(entryIds),
      textShapes,
      skippedGroups,
      skippedTables,
    }
  })
}

export async function replacePowerPointSelection(
  text: string,
): Promise<void> {
  const ppt = getPowerPointRuntime()

  if (!ppt || !hasPowerPointApi('1.5')) {
    const nativeSelection =
      await readNativePowerPointSelection(true)

    if (
      nativeSelection?.ok &&
      nativeSelection.text.trim()
    ) {
      await replaceNativePowerPointRanges(
        nativeSelection,
        [
          {
            start: 0,
            end: nativeSelection.text.length,
            target: text,
            matchedText: nativeSelection.text,
          },
        ],
      )
      return
    }

    const selectedText = await readCommonOfficeSelectedText()

    if (!selectedText.trim()) {
      throw new Error(
        'Select text, place the cursor point inside a word, or select a text shape in PowerPoint before replacing it.',
      )
    }

    await writeCommonOfficeSelectedText(text)
    return
  }

  const includeExtendedFont = supportsPowerPointExtendedFont()

  // First try an actual character/text selection.
  try {
    await ppt.run(async (context: any) => {
      const selection = context.presentation.getSelectedTextRange()
      selection.load('text')
      await context.sync()

      if (!String(selection.text ?? '').trim()) {
        throw new Error('No selected text range.')
      }

      loadPowerPointFont(selection.font, includeExtendedFont)
      await context.sync()

      const formatting = capturePowerPointFont(
        selection.font,
        includeExtendedFont,
      )

      selection.text = text

      applyPowerPointFont(
        selection.font,
        formatting,
        includeExtendedFont,
      )

      await context.sync()
    })

    return
  } catch {
    // Continue to single whole-shape replacement.
  }

  await ppt.run(async (context: any) => {
    const shapes = context.presentation.getSelectedShapes()
    const shapeCount = shapes.getCount()

    await context.sync()

    if (shapeCount.value !== 1) {
      throw new Error(
        'Select text inside one shape to use a specific Alternative. Whole-shape Alternative replacement currently requires exactly one text shape.',
      )
    }

    const shape = shapes.getItemAt(0)
    const textFrame = shape.textFrame
    textFrame.load('hasText')
    await context.sync()

    if (textFrame.hasText !== true) {
      throw new Error('The selected PowerPoint shape has no text.')
    }

    const range = textFrame.textRange
    loadPowerPointFont(range.font, includeExtendedFont)
    await context.sync()

    const formatting = capturePowerPointFont(
      range.font,
      includeExtendedFont,
    )

    range.text = text
    applyPowerPointFont(
      range.font,
      formatting,
      includeExtendedFont,
    )

    await context.sync()
  })
}

export async function insertPowerPointAtSelection(
  text: string,
): Promise<void> {
  if (
    typeof Office === 'undefined' ||
    !Office.context?.document
  ) {
    throw new Error('PowerPoint is not available.')
  }

  const ppt = getPowerPointRuntime()

  // Prevent a whole-shape selection from accidentally replacing an entire
  // text box. Insert is intended for a text cursor point or selected text.
  if (ppt && hasPowerPointApi('1.5')) {
    try {
      await ppt.run(async (context: any) => {
        const range = context.presentation.getSelectedTextRange()
        range.load('text')
        await context.sync()
      })
    } catch {
      throw new Error(
        'For Insert in PowerPoint, click inside a text box and place the cursor point (or select text) first.',
      )
    }
  }

  await new Promise<void>((resolve, reject) => {
    Office.context.document.setSelectedDataAsync(
      text,
      {
        coercionType: Office.CoercionType.Text,
      },
      (result) => {
        if (result.status === Office.AsyncResultStatus.Failed) {
          reject(
            new Error(
              result.error?.message ||
                'PowerPoint could not insert the text.',
            ),
          )
          return
        }

        resolve()
      },
    )
  })
}

export type WordSelectionKind =
  | 'selection'
  | 'cursorWord'
  | 'none'

export type WordSelectionSnapshot = {
  selectedText: string
  liveText: string
  selectionKind: WordSelectionKind
}

function normalizeWordLiveContext(value: string) {
  return String(value ?? '')
    .replace(/[\r\n\v\f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function trimWordLiveContext(value: string, maxChars = 500) {
  const normalized = normalizeWordLiveContext(value)

  if (normalized.length <= maxChars) {
    return normalized
  }

  return normalized.slice(-maxChars).trimStart()
}

/**
 * Reads Word state for both conversion and Live Suggestions.
 *
 * selectedText:
 *   Only text the user explicitly highlighted. Convert uses this.
 *
 * liveText:
 *   - highlighted text when there is a real selection;
 *   - otherwise the COMPLETE paragraph that contains the cursor point.
 *
 * Why the full paragraph?
 * -----------------------
 * The previous Step 21.1 tried to read only the text BEFORE the cursor point.
 * If the cursor was at the beginning of a paragraph, that range was empty even
 * though the paragraph contained useful Mil Abbr terms. The task pane then
 * incorrectly displayed "Waiting for selection".
 *
 * Word's paragraph collection on the current selection/insertion point is
 * available in WordApi 1.1 and is much more compatible with older Word for Mac
 * builds. Live Suggestions can analyse that paragraph without changing the
 * document.
 */
function isMilAbbrWordCharacter(value: string) {
  return /^[A-Za-z0-9'’&/.-]$/.test(value)
}

function findCursorWordFromParagraph(
  paragraphText: string,
  cursorOffset: number,
) {
  const text = String(paragraphText ?? '')
    .replace(/[\r\u0007]+$/g, '')

  if (!text) return ''

  const offset = Math.max(
    0,
    Math.min(cursorOffset, text.length),
  )

  let probe = offset

  // If the cursor point is immediately after a word, use the preceding
  // character. If it is inside/on a word, use the current character.
  if (
    probe >= text.length ||
    !isMilAbbrWordCharacter(text.charAt(probe))
  ) {
    if (
      probe > 0 &&
      isMilAbbrWordCharacter(text.charAt(probe - 1))
    ) {
      probe -= 1
    } else {
      return ''
    }
  }

  let start = probe
  let end = probe + 1

  while (
    start > 0 &&
    isMilAbbrWordCharacter(text.charAt(start - 1))
  ) {
    start -= 1
  }

  while (
    end < text.length &&
    isMilAbbrWordCharacter(text.charAt(end))
  ) {
    end += 1
  }

  return text.slice(start, end).trim()
}

async function getWordTextAtWordCursor(
  context: Word.RequestContext,
  selection: Word.Range,
  paragraph: Word.Paragraph,
): Promise<string> {
  const supportsWord13 =
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported(
      'WordApi',
      '1.3',
    ) === true

  if (!supportsWord13) {
    return ''
  }

  try {
    const paragraphStart = paragraph.getRange(
      Word.RangeLocation.start,
    )
    const beforeCursor = paragraphStart.expandTo(selection)

    beforeCursor.load('text')
    await context.sync()

    return findCursorWordFromParagraph(
      String(paragraph.text ?? ''),
      String(beforeCursor.text ?? '').length,
    )
  } catch {
    return ''
  }
}

async function getWordRangeAtWordCursor(
  context: Word.RequestContext,
): Promise<Word.Range | null> {
  const supportsWord13 =
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported(
      'WordApi',
      '1.3',
    ) === true

  if (!supportsWord13) {
    return null
  }

  const selection = context.document.getSelection()
  const paragraph = selection.paragraphs.getFirst()

  selection.load('text')
  paragraph.load('text')
  await context.sync()

  if (String(selection.text ?? '').trim()) {
    return selection
  }

  const word = await getWordTextAtWordCursor(
    context,
    selection,
    paragraph,
  )

  if (!word) return null

  const paragraphRange = paragraph.getRange(
    Word.RangeLocation.content,
  )

  const matches = paragraphRange.search(word, {
    matchCase: true,
    matchWholeWord: true,
  })

  matches.load('items/text')
  await context.sync()

  if (!matches.items.length) {
    return null
  }

  const relations = matches.items.map((range) => ({
    range,
    relation: range.compareLocationWith(selection),
  }))

  await context.sync()

  const preferredRelations = new Set<string>([
    'Contains',
    'ContainsStart',
    'ContainsEnd',
    'Equal',
    'AdjacentBefore',
    'AdjacentAfter',
  ])

  const match = relations.find(({ relation }) =>
    preferredRelations.has(String(relation.value)),
  )

  return match?.range ?? null
}

/**
 * Replaces the word under the Word cursor point without requiring the user to
 * highlight that word first.
 *
 * The word's uniform character formatting is copied to the replacement.
 */
export async function replaceWordCursorWord(
  text: string,
): Promise<void> {
  if (typeof Word === 'undefined') {
    throw new Error('Word JavaScript API is not available.')
  }

  await Word.run(async (context) => {
    const range = await getWordRangeAtWordCursor(context)

    if (!range) {
      throw new Error(
        'Place the cursor point on or immediately after a word and try again.',
      )
    }

    range.font.load(FONT_LOAD)
    await context.sync()

    const formatting = captureUniformFont(range.font)
    const inserted = range.insertText(
      text,
      Word.InsertLocation.replace,
    )

    applyFontSnapshot(inserted.font, formatting)
    inserted.select(Word.SelectionMode.end)

    await context.sync()
  })
}

export async function readWordSelectionSnapshot(): Promise<
  WordSelectionSnapshot
> {
  if (typeof Word === 'undefined') {
    return {
      selectedText: '',
      liveText: '',
      selectionKind: 'none',
    }
  }

  return Word.run(async (context) => {
    const selection = context.document.getSelection()
    const paragraph = selection.paragraphs.getFirst()

    selection.load('text')
    paragraph.load('text')

    await context.sync()

    const highlightedText = String(selection.text ?? '')

    if (highlightedText.trim()) {
      return {
        selectedText: highlightedText,
        liveText: highlightedText,
        selectionKind: 'selection',
      }
    }

    const paragraphText = trimWordLiveContext(
      String(paragraph.text ?? ''),
    )

    const cursorWord = await getWordTextAtWordCursor(
      context,
      selection,
      paragraph,
    )

    return {
      // This is intentionally exposed as selectedText to the current UI so
      // the Selected Text card behaves like PowerPoint even when Word only
      // has a cursor point.
      selectedText: cursorWord,
      liveText: paragraphText || cursorWord,
      selectionKind: cursorWord
        ? 'cursorWord'
        : 'none',
    }
  })
}

export async function readWordSelection(): Promise<string> {
  const snapshot = await readWordSelectionSnapshot()
  return snapshot.selectedText
}

/**
 * Converts known phrases inside the current Word selection.
 *
 * Important:
 * - Only matching child ranges are replaced.
 * - Unrelated selected text is untouched.
 * - Uniform character formatting on each matched phrase is copied to the
 *   inserted abbreviation/full form.
 * - Paragraph/table/list structure is not replaced.
 */
function normalizeRuleSource(value: string) {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
}

function sourcesMayOverlap(a: string, b: string) {
  const left = normalizeRuleSource(a)
  const right = normalizeRuleSource(b)

  if (!left || !right) return false
  if (left === right) return true

  // Conservative containment check. With Word whole-word search this may
  // occasionally separate rules that would actually be safe together, but it
  // prevents long/short source phrases from modifying the same text range.
  if (left.includes(right) || right.includes(left)) {
    return true
  }

  // Detect phrase-edge overlaps such as:
  //   "Air Defence" + "Defence Plan"
  //
  // These should not be queued in the same Office.js sync.
  const leftWords = left.split(/\s+/)
  const rightWords = right.split(/\s+/)
  const maxOverlap = Math.min(leftWords.length, rightWords.length) - 1

  for (let size = 1; size <= maxOverlap; size += 1) {
    const leftSuffix = leftWords.slice(-size).join(' ')
    const rightPrefix = rightWords.slice(0, size).join(' ')

    if (leftSuffix === rightPrefix) return true

    const rightSuffix = rightWords.slice(-size).join(' ')
    const leftPrefix = leftWords.slice(0, size).join(' ')

    if (rightSuffix === leftPrefix) return true
  }

  return false
}

function buildConflictFreeRuleLayers(
  rules: ConversionRule[],
): ConversionRule[][] {
  const layers: ConversionRule[][] = []

  for (const rule of rules) {
    let placed = false

    for (const layer of layers) {
      const conflicts = layer.some((existing) =>
        sourcesMayOverlap(existing.source, rule.source),
      )

      if (!conflicts) {
        layer.push(rule)
        placed = true
        break
      }
    }

    if (!placed) {
      layers.push([rule])
    }
  }

  return layers
}

function chunkRules(
  rules: ConversionRule[],
  size = 120,
): ConversionRule[][] {
  const chunks: ConversionRule[][] = []

  for (let index = 0; index < rules.length; index += size) {
    chunks.push(rules.slice(index, index + size))
  }

  return chunks
}

function hasWordApi13() {
  return (
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported(
      'WordApi',
      '1.3',
    ) === true
  )
}

function isCompleteUniformFont(font: Word.Font) {
  const underline = String(font.underline ?? '').toLowerCase()
  const highlight = font.highlightColor

  return (
    typeof font.name === 'string' &&
    font.name.trim().length > 0 &&
    typeof font.size === 'number' &&
    Number.isFinite(font.size) &&
    font.size > 0 &&
    typeof font.bold === 'boolean' &&
    typeof font.italic === 'boolean' &&
    underline.length > 0 &&
    underline !== 'mixed' &&
    typeof font.color === 'string' &&
    font.color.trim().length > 0 &&
    (highlight === null ||
      (typeof highlight === 'string' &&
        highlight.trim().length > 0)) &&
    typeof font.strikeThrough === 'boolean' &&
    typeof font.subscript === 'boolean' &&
    typeof font.superscript === 'boolean'
  )
}

type WordSmartSlice = {
  range: Word.Range
  text: string
  uniformFont: FontSnapshot | null
  matchedRuleKeys: Set<string>
}

type WordSmartSearchJob = {
  slice: WordSmartSlice
  rule: ConversionRule
}

function createOfficeProgressEmitter(
  onProgress: OfficeConversionProgressHandler | undefined,
  totalWork: number,
) {
  const startedAt = Date.now()
  let lastPercent = 0
  let smoothedEta: number | undefined

  return (
    phase: OfficeConversionProgress['phase'],
    completed: number,
    label?: string,
    forcePercent?: number,
  ) => {
    const safeTotal = Math.max(totalWork, 1)
    const rawPercent =
      typeof forcePercent === 'number'
        ? forcePercent
        : (Math.max(0, completed) / safeTotal) * 100

    const percent =
      phase === 'finalizing'
        ? 100
        : Math.max(
            lastPercent,
            Math.min(99, rawPercent),
          )

    lastPercent = percent

    const elapsedSeconds = Math.max(
      0,
      (Date.now() - startedAt) / 1000,
    )

    let etaSeconds: number | undefined

    if (
      percent >= 2 &&
      percent < 100 &&
      elapsedSeconds >= 1
    ) {
      const rawEta =
        elapsedSeconds * ((100 - percent) / percent)

      smoothedEta =
        typeof smoothedEta === 'number'
          ? smoothedEta * 0.72 + rawEta * 0.28
          : rawEta

      etaSeconds = Math.max(0, smoothedEta)
    }

    onProgress?.({
      completed: Math.max(0, completed),
      total: safeTotal,
      phase,
      label,
      percent,
      elapsedSeconds,
      etaSeconds,
    })
  }
}

async function replaceKnownPhrasesInWordSelectionLegacyBatched(
  matchedRules: ConversionRule[],
  expectedMatches: number,
  onProgress?: OfficeConversionProgressHandler,
): Promise<WordPhraseConversionResult> {
  const rules = Array.from(
    new Map(
      matchedRules.map((rule) => [
        normalizeRuleSource(rule.source),
        rule,
      ]),
    ).values(),
  ).sort((a, b) => {
    if (b.source.length !== a.source.length) {
      return b.source.length - a.source.length
    }

    if (b.priority !== a.priority) {
      return b.priority - a.priority
    }

    return a.source.localeCompare(b.source)
  })

  const layers = buildConflictFreeRuleLayers(rules)
  const estimatedMatches = Math.max(expectedMatches, 1)
  const totalWork =
    rules.length +
    estimatedMatches * 2 +
    1

  const emit = createOfficeProgressEmitter(
    onProgress,
    totalWork,
  )

  return Word.run(async (context) => {
    const selection = context.document.getSelection()
    let count = 0
    let workDone = 0
    const entryIds = new Set<number>()

    emit('preparing', 0, 'Preparing conversion', 1)

    for (const layer of layers) {
      const batches = chunkRules(layer, 180)

      for (const batch of batches) {
        const jobs = batch.map((rule) => {
          const results = selection.search(rule.source, {
            matchCase: false,
            matchWholeWord: true,
            ignorePunct: false,
            ignoreSpace: false,
          })

          results.load('items')

          return {
            rule,
            results,
          }
        })

        await context.sync()

        workDone += batch.length
        emit('searching', workDone, 'Scanning selected text')

        const matchedJobs = jobs.filter(
          (job) => job.results.items.length > 0,
        )

        if (!matchedJobs.length) {
          continue
        }

        let batchMatchCount = 0

        for (const job of matchedJobs) {
          for (const range of job.results.items) {
            range.font.load(FONT_LOAD)
            batchMatchCount += 1
          }
        }

        await context.sync()

        workDone += batchMatchCount
        emit('formatting', workDone, 'Reading formatting')

        const prepared: Array<{
          range: Word.Range
          font: FontSnapshot
          rule: ConversionRule
        }> = []

        for (const job of matchedJobs) {
          for (const range of job.results.items) {
            prepared.push({
              range,
              font: captureUniformFont(range.font),
              rule: job.rule,
            })
          }
        }

        for (const item of prepared) {
          const inserted = item.range.insertText(
            item.rule.target,
            Word.InsertLocation.replace,
          )

          applyFontSnapshot(inserted.font, item.font)

          count += 1
          entryIds.add(item.rule.entryId)
        }

        await context.sync()

        workDone += prepared.length
        emit('replacing', workDone, 'Applying replacements')

        await Promise.resolve()
      }
    }

    emit(
      'finalizing',
      totalWork,
      'Finishing conversion',
      100,
    )

    selection.select(Word.SelectionMode.end)
    await context.sync()

    return {
      count,
      entryIds: Array.from(entryIds),
    }
  })
}

/**
 * Converts known phrases inside the current Word selection.
 *
 * SPEED DESIGN
 * ------------
 * Older versions did:
 *
 *   search 1 -> sync
 *   font 1   -> sync
 *   replace  -> sync
 *   search 2 -> sync
 *   ...
 *
 * For hundreds of detected source phrases this meant hundreds/thousands of
 * Office.js round trips.
 *
 * This version batches many independent searches into the SAME Word.run sync:
 *
 *   up to 120 searches -> 1 sync
 *   all matching fonts -> 1 sync
 *   all replacements   -> 1 sync
 *
 * Rules that can overlap are placed in separate layers so a long phrase and a
 * shorter phrase cannot fight over the same Word range.
 */
export async function replaceKnownPhrasesInWordSelection(
  matchedRules: ConversionRule[],
  matches: ConversionMatch[] = [],
  onProgress?: OfficeConversionProgressHandler,
): Promise<WordPhraseConversionResult> {
  if (typeof Word === 'undefined') {
    throw new Error('Word JavaScript API is not available.')
  }

  if (!matchedRules.length) {
    return { count: 0, entryIds: [] }
  }

  const rules = Array.from(
    new Map(
      matchedRules.map((rule) => [
        normalizeRuleSource(rule.source),
        rule,
      ]),
    ).values(),
  ).sort((a, b) => {
    if (b.source.length !== a.source.length) {
      return b.source.length - a.source.length
    }

    if (b.priority !== a.priority) {
      return b.priority - a.priority
    }

    return a.source.localeCompare(b.source)
  })

  /**
   * The paragraph-smart path needs Range.intersectWithOrNullObject,
   * available in WordApi 1.3.
   *
   * Older Word builds keep the Step 23 global batched engine.
   */
  if (!hasWordApi13()) {
    return replaceKnownPhrasesInWordSelectionLegacyBatched(
      rules,
      matches.length,
      onProgress,
    )
  }

  return Word.run(async (context) => {
    const selection = context.document.getSelection()
    const paragraphs = selection.paragraphs

    paragraphs.load('items')
    await context.sync()

    /**
     * Step 23.1 speed strategy
     * ------------------------
     * Step 23 searched every detected rule across the entire 15-page
     * selection. With hundreds of rules, Word repeatedly scanned the same
     * large range.
     *
     * Step 23.1 first slices the selection by paragraph, then searches a rule
     * only inside paragraph slices where the local conversion engine already
     * proved that source occurs.
     *
     * This dramatically reduces Word's search scope.
     */
    const candidateSlices = paragraphs.items.map((paragraph) => {
      const paragraphContent = paragraph.getRange(
        Word.RangeLocation.content,
      )

      const range =
        paragraphContent.intersectWithOrNullObject(selection)

      range.load('isNullObject,text')
      range.font.load(FONT_LOAD)

      return range
    })

    await context.sync()

    const slices: WordSmartSlice[] = []

    for (const range of candidateSlices) {
      if (range.isNullObject) continue

      const text = String(range.text ?? '')
      if (!text.trim()) continue

      const analysis = convertTextByRules(text, rules)
      if (!analysis.count) continue

      const matchedRuleKeys = new Set(
        analysis.matchedRules.map((rule) =>
          normalizeRuleSource(rule.source),
        ),
      )

      slices.push({
        range,
        text,
        uniformFont: isCompleteUniformFont(range.font)
          ? captureUniformFont(range.font)
          : null,
        matchedRuleKeys,
      })
    }

    /**
     * If paragraph slicing unexpectedly produces no convertible slice before
     * any document mutation occurs, use the proven Step 23 engine.
     */
    if (!slices.length) {
      throw new Error(
        'Mil Abbr could not prepare the selected Word paragraphs. Reselect the text and try again.',
      )
    }

    const layers = buildConflictFreeRuleLayers(rules)

    /**
     * Keep jobs attached to their paragraph slice.
     *
     * Step 23.1 processed one conflict layer across the whole document before
     * moving to the next layer. That was fast, but Office could visibly apply
     * changes from lower paragraphs before all work near the top was complete.
     *
     * Step 23.1.4 keeps the formatting-safe conflict layers, but advances
     * through the document in small TOP -> BOTTOM paragraph groups.
     */
    const sliceLayerJobs: WordSmartSearchJob[][][] =
      slices.map((slice) =>
        layers.map((layer) =>
          layer
            .filter((rule) =>
              slice.matchedRuleKeys.has(
                normalizeRuleSource(rule.source),
              ),
            )
            .map((rule) => ({
              slice,
              rule,
            })),
        ),
      )

    const totalSearchJobs = sliceLayerJobs.reduce(
      (total, sliceLayers) =>
        total +
        sliceLayers.reduce(
          (sliceTotal, jobs) =>
            sliceTotal + jobs.length,
          0,
        ),
      0,
    )

    const localExpectedMatches = slices.reduce(
      (total, slice) =>
        total +
        convertTextByRules(slice.text, rules).count,
      0,
    )

    const expectedMatches = Math.max(
      matches.length,
      localExpectedMatches,
      1,
    )

    /**
     * Work units:
     * - each scoped Word search = 1
     * - formatting stage per found match = 1
     * - replacement stage per found match = 1
     * - final selection update = 1
     *
     * Keeping one monotonic work counter gives the ETA a much steadier signal
     * than phase-only percentages.
     */
    const totalWork =
      Math.max(totalSearchJobs, 1) +
      expectedMatches * 2 +
      1

    const emit = createOfficeProgressEmitter(
      onProgress,
      totalWork,
    )

    let workDone = 0
    let count = 0
    const entryIds = new Set<number>()

    emit(
      'preparing',
      workDone,
      `Prepared ${slices.length} paragraph slice${
        slices.length === 1 ? '' : 's'
      }`,
      2,
    )

    /**
     * Sixteen paragraphs per visual group keeps most of Step 23.1's speed,
     * while making the visible conversion direction clearly TOP -> BOTTOM.
     *
     * Inside a paragraph group we still keep conflict layers separate, so
     * overlapping source phrases cannot replace each other incorrectly.
     */
    const paragraphGroupSize = 16

    for (
      let groupStart = 0;
      groupStart < sliceLayerJobs.length;
      groupStart += paragraphGroupSize
    ) {
      const group = sliceLayerJobs.slice(
        groupStart,
        groupStart + paragraphGroupSize,
      )

      for (
        let layerIndex = 0;
        layerIndex < layers.length;
        layerIndex += 1
      ) {
        const jobs = group.flatMap(
          (sliceLayers) =>
            sliceLayers[layerIndex] ?? [],
        )

        if (!jobs.length) continue

        const batchSize = 220

        for (
          let index = 0;
          index < jobs.length;
          index += batchSize
        ) {
          const batch = jobs.slice(
            index,
            index + batchSize,
          )

          const searches = batch.map((job) => {
            const results = job.slice.range.search(
              job.rule.source,
              {
                matchCase: false,
                matchWholeWord: true,
                ignorePunct: false,
                ignoreSpace: false,
              },
            )

            results.load('items')

            return {
              ...job,
              results,
            }
          })

          await context.sync()

          workDone += batch.length

          emit(
            'searching',
            workDone,
            `Scanning from top · paragraphs ${
              groupStart + 1
            }–${Math.min(
              groupStart + group.length,
              sliceLayerJobs.length,
            )}`,
          )

          const found: Array<{
            range: Word.Range
            rule: ConversionRule
            font: FontSnapshot | null
          }> = []

          const mixedFormattingRanges: Word.Range[] = []

          for (const search of searches) {
            for (const range of search.results.items) {
              const uniformFont =
                search.slice.uniformFont

              found.push({
                range,
                rule: search.rule,
                font: uniformFont,
              })

              if (!uniformFont) {
                range.font.load(FONT_LOAD)
                mixedFormattingRanges.push(range)
              }
            }
          }

          if (mixedFormattingRanges.length) {
            await context.sync()
          }

          for (const item of found) {
            if (!item.font) {
              item.font = captureUniformFont(
                item.range.font,
              )
            }
          }

          workDone += found.length

          emit(
            'formatting',
            workDone,
            mixedFormattingRanges.length
              ? 'Preserving mixed formatting'
              : 'Formatting already cached',
          )

          for (const item of found) {
            const inserted = item.range.insertText(
              item.rule.target,
              Word.InsertLocation.replace,
            )

            if (item.font) {
              applyFontSnapshot(
                inserted.font,
                item.font,
              )
            }

            count += 1
            entryIds.add(item.rule.entryId)
          }

          if (found.length) {
            await context.sync()
          }

          workDone += found.length

          emit(
            'replacing',
            workDone,
            `Applied ${count} replacement${
              count === 1 ? '' : 's'
            } · moving downward`,
          )

          await new Promise<void>((resolve) =>
            window.setTimeout(resolve, 0),
          )
        }
      }
    }

    emit(
      'finalizing',
      totalWork,
      'Finishing conversion',
      100,
    )

    selection.select(Word.SelectionMode.end)
    await context.sync()

    return {
      count,
      entryIds: Array.from(entryIds),
    }
  })
}

/**
 * Replaces the entire Word selection and copies its uniform formatting.
 * Kept for future exact-selection operations.
 */
export async function replaceWordSelection(text: string): Promise<void> {
  if (typeof Word === 'undefined') {
    throw new Error('Word JavaScript API is not available.')
  }

  await Word.run(async (context) => {
    const selection = context.document.getSelection()
    selection.font.load(FONT_LOAD)
    await context.sync()

    const formatting = captureUniformFont(selection.font)
    const inserted = selection.insertText(text, Word.InsertLocation.replace)

    applyFontSnapshot(inserted.font, formatting)
    inserted.select(Word.SelectionMode.end)

    await context.sync()
  })
}

export async function insertWordAtCursor(text: string): Promise<void> {
  if (typeof Word === 'undefined') {
    throw new Error('Word JavaScript API is not available.')
  }

  await Word.run(async (context) => {
    const selection = context.document.getSelection()
    const inserted = selection.insertText(text, Word.InsertLocation.end)
    inserted.select(Word.SelectionMode.end)
    await context.sync()
  })
}

/**
 * Runs Microsoft Word's own native Undo command.
 *
 * Word.Document.undo() belongs to WordApiDesktop 1.4, so the add-in must
 * feature-detect it at runtime. Calling the native command means Mil Abbr
 * participates in the same Undo history as Word itself.
 */
export async function undoLastWordAction(): Promise<boolean> {
  if (typeof Word === 'undefined' || typeof Office === 'undefined') {
    throw new Error('Microsoft Word is not available.')
  }

  const supported = Office.context.requirements.isSetSupported(
    'WordApiDesktop',
    '1.4',
  )

  if (!supported) {
    throw new Error(
      'This Word version does not expose native Undo to Office add-ins. Update Microsoft Word, or use Command+Z.',
    )
  }

  return Word.run(async (context) => {
    type UndoResult = { value: boolean }
    type WordDocumentWithUndo = {
      undo: (times?: number) => UndoResult
    }

    const documentWithUndo =
      context.document as unknown as WordDocumentWithUndo

    const result = documentWithUndo.undo(1)
    await context.sync()

    return result.value === true
  })
}

export function subscribeToDocumentSelectionChanged(
  handler: () => void,
): () => void {
  if (!hasOfficeRuntime() || !Office.context?.document) {
    return () => {}
  }

  Office.context.document.addHandlerAsync(
    Office.EventType.DocumentSelectionChanged,
    handler,
  )

  return () => {
    try {
      Office.context.document.removeHandlerAsync(
        Office.EventType.DocumentSelectionChanged,
        { handler },
      )
    } catch {
      // Office may already be unloading the task pane.
    }
  }
}
