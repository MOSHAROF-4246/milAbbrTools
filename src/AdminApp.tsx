import React from 'react'
import './admin-step28.css'
import { suggestCategory } from './adminCategorizer'
import {
  Button,
  Input,
  Spinner,
  Text,
} from '@fluentui/react-components'
import {
  Add20Regular,
  ArrowDownload20Regular,
  ArrowUpload20Regular,
  Checkmark20Regular,
  Delete20Regular,
  Dismiss20Regular,
  Edit20Regular,
  Eye20Regular,
  EyeOff20Regular,
  Home20Regular,
  Search20Regular,
  Settings20Regular,
  SignOut20Regular,
} from '@fluentui/react-icons'
import {
  type AbbreviationRow,
  type AbbreviationSort,
  type AutoCategoryPreview,
  type CategoryRow,
  type ReleaseRow,
  type MappingValidationRow,
  autoCategorizeAbbreviations,
  previewAutoCategorize,
  buildReleaseSnapshot,
  createAbbreviation,
  createCategory,
  deleteAbbreviation,
  deleteCategory,
  fetchAbbreviations,
  fetchCategories,
  fetchReleaseSnapshot,
  fetchReleases,
  fetchMappingValidations,
  importAbbreviationRecords,
  publishRelease,
  updateAbbreviation,
  updateCategory,
  bulkAssignAbbreviationCategory,
  bulkSetAbbreviationActive,
  markAbbreviationsReviewed,
  upsertMappingValidation,
  deleteMappingValidation,
} from './adminData'

type AdminSection = 'dashboard' | 'dictionary' | 'review' | 'categories' | 'releases'

type AdminAppProps = {
  adminEmail: string
  adminRole: string
  onLogout: () => Promise<void> | void
}

type AbbreviationForm = {
  abbreviation: string
  full_form: string
  category_id: string
  aliases: string
  notes: string
  priority: string
  active: boolean
}

type CategoryForm = {
  name: string
  description: string
  sort_order: string
  active: boolean
}

type ReviewFilter =
  | 'all'
  | 'needs-review'
  | 'unreviewed-auto'
  | 'exact-duplicates'
  | 'full-conflicts'
  | 'abbreviation-conflicts'
  | 'alias-conflicts'
  | 'validated-mappings'
  | 'stale-validations'
  | 'inactive'

type MappingValidationKind = MappingValidationRow['validation_type']

type MappingReviewGroup = {
  kind: MappingValidationKind
  key: string
  rows: AbbreviationRow[]
  signature: string
  status: 'unresolved' | 'validated' | 'stale'
  validation?: MappingValidationRow
}

type ConflictAnalysis = {
  exactDuplicateGroups: Map<string, AbbreviationRow[]>
  fullFormConflictGroups: Map<string, AbbreviationRow[]>
  abbreviationConflictGroups: Map<string, AbbreviationRow[]>
  aliasConflictGroups: Map<string, AbbreviationRow[]>
  validatedFullFormGroups: Map<string, AbbreviationRow[]>
  validatedAbbreviationGroups: Map<string, AbbreviationRow[]>
  exactDuplicateIds: Set<number>
  fullFormConflictIds: Set<number>
  abbreviationConflictIds: Set<number>
  aliasConflictIds: Set<number>
}

const normalizeConflictKey = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, ' ')

const mappingGroupSignature = (
  kind: MappingValidationKind,
  key: string,
  rows: AbbreviationRow[],
) => [
  kind,
  key,
  ...rows
    .map((row) => [
      row.id,
      normalizeConflictKey(row.full_form),
      normalizeConflictKey(row.abbreviation),
    ].join(':'))
    .sort(),
].join('|')

function analyseConflicts(
  entries: AbbreviationRow[],
  validations: MappingValidationRow[],
): ConflictAnalysis {
  const exactMap = new Map<string, AbbreviationRow[]>()
  const fullMap = new Map<string, AbbreviationRow[]>()
  const abbreviationMap = new Map<string, AbbreviationRow[]>()
  const aliasMap = new Map<string, AbbreviationRow[]>()

  const add = (
    map: Map<string, AbbreviationRow[]>,
    key: string,
    entry: AbbreviationRow,
  ) => {
    if (!key) return
    const current = map.get(key) ?? []
    if (!current.some((item) => item.id === entry.id)) current.push(entry)
    map.set(key, current)
  }

  for (const entry of entries) {
    const fullKey = normalizeConflictKey(entry.full_form)
    const abbreviationKey = normalizeConflictKey(entry.abbreviation)

    add(exactMap, `${fullKey}\u0000${abbreviationKey}`, entry)
    add(fullMap, fullKey, entry)
    add(abbreviationMap, abbreviationKey, entry)

    const terms = [...entry.aliases, ...entry.search_terms]
      .map(normalizeConflictKey)
      .filter((term) => term.length >= 3)

    for (const term of new Set(terms)) add(aliasMap, term, entry)
  }

  const exactDuplicateGroups = new Map(
    [...exactMap].filter(([, rows]) => rows.length > 1),
  )

  const fullCandidates = new Map(
    [...fullMap].filter(([, rows]) => {
      const abbreviations = new Set(
        rows.map((row) => normalizeConflictKey(row.abbreviation)),
      )
      return rows.length > 1 && abbreviations.size > 1
    }),
  )

  const abbreviationCandidates = new Map(
    [...abbreviationMap].filter(([, rows]) => {
      const fullForms = new Set(
        rows.map((row) => normalizeConflictKey(row.full_form)),
      )
      return rows.length > 1 && fullForms.size > 1
    }),
  )

  const isValidated = (
    kind: MappingValidationKind,
    key: string,
    rows: AbbreviationRow[],
  ) => {
    const signature = mappingGroupSignature(kind, key, rows)
    return validations.some(
      (validation) =>
        validation.validation_type === kind &&
        validation.group_key === key &&
        validation.group_signature === signature,
    )
  }

  const validatedFullFormGroups = new Map(
    [...fullCandidates].filter(([key, rows]) =>
      isValidated('full_variants', key, rows)),
  )

  const validatedAbbreviationGroups = new Map(
    [...abbreviationCandidates].filter(([key, rows]) =>
      isValidated('abbreviation_multi_mapping', key, rows)),
  )

  const fullFormConflictGroups = new Map(
    [...fullCandidates].filter(([key, rows]) =>
      !isValidated('full_variants', key, rows)),
  )

  const abbreviationConflictGroups = new Map(
    [...abbreviationCandidates].filter(([key, rows]) =>
      !isValidated('abbreviation_multi_mapping', key, rows)),
  )

  const validatedIdSets = [
    ...validatedFullFormGroups.values(),
    ...validatedAbbreviationGroups.values(),
  ].map((rows) => new Set(rows.map((row) => row.id)))

  const aliasCoveredByValidatedMapping = (rows: AbbreviationRow[]) =>
    validatedIdSets.some((validatedIds) =>
      rows.every((row) => validatedIds.has(row.id)),
    )

  const aliasConflictGroups = new Map(
    [...aliasMap].filter(
      ([, rows]) =>
        rows.length > 1 &&
        !aliasCoveredByValidatedMapping(rows),
    ),
  )

  const idsFor = (groups: Map<string, AbbreviationRow[]>) =>
    new Set([...groups.values()].flat().map((row) => row.id))

  return {
    exactDuplicateGroups,
    fullFormConflictGroups,
    abbreviationConflictGroups,
    aliasConflictGroups,
    validatedFullFormGroups,
    validatedAbbreviationGroups,
    exactDuplicateIds: idsFor(exactDuplicateGroups),
    fullFormConflictIds: idsFor(fullFormConflictGroups),
    abbreviationConflictIds: idsFor(abbreviationConflictGroups),
    aliasConflictIds: idsFor(aliasConflictGroups),
  }
}

function rowsForMappingValidation(
  entries: AbbreviationRow[],
  validation: MappingValidationRow,
) {
  return entries.filter((entry) => {
    if (validation.validation_type === 'full_variants') {
      return normalizeConflictKey(entry.full_form) === validation.group_key
    }
    return normalizeConflictKey(entry.abbreviation) === validation.group_key
  })
}

const emptyAbbreviationForm: AbbreviationForm = {
  abbreviation: '',
  full_form: '',
  category_id: '',
  aliases: '',
  notes: '',
  priority: '0',
  active: true,
}

const emptyCategoryForm: CategoryForm = {
  name: '',
  description: '',
  sort_order: '0',
  active: true,
}

function nextPatchVersion(current?: string) {
  if (!current) return '1.0.0'
  const p = current.split('.').map((part) => Number(part) || 0)
  return `${p[0]}.${p[1]}.${p[2] + 1}`
}

export default function AdminApp({
  adminEmail,
  adminRole,
  onLogout,
}: AdminAppProps) {
  const [section, setSection] = React.useState<AdminSection>('dashboard')
  const [entries, setEntries] = React.useState<AbbreviationRow[]>([])
  const [categories, setCategories] = React.useState<CategoryRow[]>([])
  const [releases, setReleases] = React.useState<ReleaseRow[]>([])
  const [mappingValidations, setMappingValidations] = React.useState<MappingValidationRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [categoryFilter, setCategoryFilter] = React.useState('All categories')
  const [sort, setSort] = React.useState<AbbreviationSort>('full-asc')
  const [categoryPreview, setCategoryPreview] = React.useState<AutoCategoryPreview | null>(null)
  const [reviewFilter, setReviewFilter] = React.useState<ReviewFilter>('all')
  const [selectedReviewIds, setSelectedReviewIds] = React.useState<Set<number>>(new Set())
  const [bulkCategoryId, setBulkCategoryId] = React.useState('')
  const [mappingGroupQuery, setMappingGroupQuery] = React.useState('')

  const [entryEditorOpen, setEntryEditorOpen] = React.useState(false)
  const [editingEntry, setEditingEntry] = React.useState<AbbreviationRow | null>(null)
  const [entryForm, setEntryForm] = React.useState<AbbreviationForm>(emptyAbbreviationForm)

  const [categoryEditorOpen, setCategoryEditorOpen] = React.useState(false)
  const [editingCategory, setEditingCategory] = React.useState<CategoryRow | null>(null)
  const [categoryForm, setCategoryForm] = React.useState<CategoryForm>(emptyCategoryForm)

  const importRef = React.useRef<HTMLInputElement>(null)

  const loadAll = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextEntries, nextCategories, nextReleases, nextMappingValidations] = await Promise.all([
        fetchAbbreviations(sort),
        fetchCategories(),
        fetchReleases(),
        fetchMappingValidations(),
      ])
      setEntries(nextEntries)
      setCategories(nextCategories)
      setReleases(nextReleases)
      setMappingValidations(nextMappingValidations)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load database.')
    } finally {
      setLoading(false)
    }
  }, [sort])

  React.useEffect(() => {
    void loadAll()
  }, [loadAll])

  React.useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2600)
    return () => window.clearTimeout(timer)
  }, [notice])


  React.useEffect(() => {
    setSelectedReviewIds((current) => {
      const validIds = new Set(entries.map((entry) => entry.id))
      const next = new Set([...current].filter((id) => validIds.has(id)))
      return next.size === current.size ? current : next
    })
  }, [entries])

  const filteredEntries = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries.filter((entry) => {
      const matchesQuery =
        !needle ||
        entry.abbreviation.toLowerCase().includes(needle) ||
        entry.full_form.toLowerCase().includes(needle) ||
        entry.aliases.some((alias) => alias.toLowerCase().includes(needle)) ||
        entry.search_terms.some((term) => term.toLowerCase().includes(needle))

      const needsReview =
        !entry.category_id ||
        entry.category?.name === 'Other / Review Required' ||
        (
          entry.category_source === 'auto' &&
          entry.category_confidence !== null &&
          entry.category_confidence < 70
        )

      const matchesCategory =
        categoryFilter === 'All categories' ||
        (categoryFilter === 'Needs review (<70%)' && needsReview) ||
        (categoryFilter === 'Auto-categorized' && entry.category_source === 'auto') ||
        (
          categoryFilter === 'Manual categories' &&
          Boolean(entry.category_id) &&
          entry.category_source !== 'auto'
        ) ||
        (categoryFilter === 'Uncategorised' && !entry.category_id) ||
        entry.category?.name === categoryFilter

      return matchesQuery && matchesCategory
    })
  }, [entries, query, categoryFilter])

  const activeCount = entries.filter((entry) => entry.active).length

  const uncategorisedCount = entries.filter((entry) => !entry.category_id).length
  const reviewQueueCount = entries.filter(
    (entry) =>
      !entry.category_id ||
      entry.category?.name === 'Other / Review Required' ||
      (
        entry.category_source === 'auto' &&
        entry.category_confidence !== null &&
        entry.category_confidence < 70
      ),
  ).length


  const reviewedCount = entries.filter((entry) => Boolean(entry.reviewed_at)).length
  const unreviewedAutoCount = entries.filter(
    (entry) => entry.category_source === 'auto' && !entry.reviewed_at,
  ).length
  const manualCategoryCount = entries.filter(
    (entry) => entry.category_id && entry.category_source !== 'auto',
  ).length
  const conflictAnalysis = React.useMemo(
    () => analyseConflicts(entries, mappingValidations),
    [entries, mappingValidations],
  )

  const validationForGroup = React.useCallback((
    kind: MappingValidationKind,
    key: string,
    rows: AbbreviationRow[],
  ) => {
    const signature = mappingGroupSignature(kind, key, rows)
    return mappingValidations.find(
      (validation) =>
        validation.validation_type === kind &&
        validation.group_key === key &&
        validation.group_signature === signature,
    )
  }, [mappingValidations])

  const validatedMappingGroups = React.useMemo<MappingReviewGroup[]>(() => {
    const groups: MappingReviewGroup[] = []

    for (const [key, rows] of conflictAnalysis.validatedFullFormGroups) {
      groups.push({
        kind: 'full_variants',
        key,
        rows,
        signature: mappingGroupSignature('full_variants', key, rows),
        status: 'validated',
        validation: validationForGroup('full_variants', key, rows),
      })
    }

    for (const [key, rows] of conflictAnalysis.validatedAbbreviationGroups) {
      groups.push({
        kind: 'abbreviation_multi_mapping',
        key,
        rows,
        signature: mappingGroupSignature('abbreviation_multi_mapping', key, rows),
        status: 'validated',
        validation: validationForGroup('abbreviation_multi_mapping', key, rows),
      })
    }

    return groups.sort((a, b) => a.key.localeCompare(b.key))
  }, [conflictAnalysis, validationForGroup])

  const staleMappingGroups = React.useMemo<MappingReviewGroup[]>(() => {
    const groups: MappingReviewGroup[] = []

    for (const validation of mappingValidations) {
      const rows = rowsForMappingValidation(entries, validation)
      const currentSignature = mappingGroupSignature(
        validation.validation_type,
        validation.group_key,
        rows,
      )

      if (currentSignature === validation.group_signature) continue

      groups.push({
        kind: validation.validation_type,
        key: validation.group_key,
        rows,
        signature: currentSignature,
        status: 'stale',
        validation,
      })
    }

    return groups.sort((a, b) => a.key.localeCompare(b.key))
  }, [entries, mappingValidations])

  const validatedMappingGroupCount = validatedMappingGroups.length
  const staleValidationCount = staleMappingGroups.length

  const validatedMappingIds = React.useMemo(
    () => new Set(validatedMappingGroups.flatMap((group) => group.rows.map((row) => row.id))),
    [validatedMappingGroups],
  )

  const staleMappingIds = React.useMemo(
    () => new Set(staleMappingGroups.flatMap((group) => group.rows.map((row) => row.id))),
    [staleMappingGroups],
  )

  const qualityHasWarnings =
    reviewQueueCount > 0 ||
    conflictAnalysis.exactDuplicateGroups.size > 0 ||
    conflictAnalysis.fullFormConflictGroups.size > 0 ||
    conflictAnalysis.abbreviationConflictGroups.size > 0 ||
    conflictAnalysis.aliasConflictGroups.size > 0 ||
    staleValidationCount > 0

  const mappingReviewGroups = React.useMemo<MappingReviewGroup[]>(() => {
    let groups: MappingReviewGroup[] = []

    if (reviewFilter === 'full-conflicts') {
      groups = [...conflictAnalysis.fullFormConflictGroups.entries()].map(([key, rows]) => ({
        kind: 'full_variants',
        key,
        rows,
        signature: mappingGroupSignature('full_variants', key, rows),
        status: 'unresolved',
      }))
    } else if (reviewFilter === 'abbreviation-conflicts') {
      groups = [...conflictAnalysis.abbreviationConflictGroups.entries()].map(([key, rows]) => ({
        kind: 'abbreviation_multi_mapping',
        key,
        rows,
        signature: mappingGroupSignature('abbreviation_multi_mapping', key, rows),
        status: 'unresolved',
      }))
    } else if (reviewFilter === 'validated-mappings') {
      groups = validatedMappingGroups
    } else if (reviewFilter === 'stale-validations') {
      groups = staleMappingGroups
    }

    const needle = mappingGroupQuery.trim().toLowerCase()
    if (!needle) return groups

    return groups.filter((group) => {
      const searchable = [
        group.key,
        ...group.rows.flatMap((row) => [
          row.full_form,
          row.abbreviation,
          row.category?.name ?? '',
          ...row.aliases,
          ...row.search_terms,
        ]),
      ]
        .join(' ')
        .toLowerCase()

      return searchable.includes(needle)
    })
  }, [
    reviewFilter,
    conflictAnalysis,
    validatedMappingGroups,
    staleMappingGroups,
    mappingGroupQuery,
  ])

  const qualityBreakdown = [
    reviewQueueCount ? `${reviewQueueCount} review queue` : '',
    conflictAnalysis.exactDuplicateGroups.size
      ? `${conflictAnalysis.exactDuplicateGroups.size} duplicate groups`
      : '',
    conflictAnalysis.fullFormConflictGroups.size
      ? `${conflictAnalysis.fullFormConflictGroups.size} variant groups`
      : '',
    conflictAnalysis.abbreviationConflictGroups.size
      ? `${conflictAnalysis.abbreviationConflictGroups.size} multi-mapping groups`
      : '',
    conflictAnalysis.aliasConflictGroups.size
      ? `${conflictAnalysis.aliasConflictGroups.size} alias/search overlaps`
      : '',
    staleValidationCount
      ? `${staleValidationCount} stale validations`
      : '',
  ].filter(Boolean)

  const reviewRows = React.useMemo(() => {
    return entries.filter((entry) => {
      const needsReview =
        !entry.category_id ||
        entry.category?.name === 'Other / Review Required' ||
        (
          entry.category_source === 'auto' &&
          entry.category_confidence !== null &&
          entry.category_confidence < 70
        )

      switch (reviewFilter) {
        case 'needs-review':
          return needsReview
        case 'unreviewed-auto':
          return entry.category_source === 'auto' && !entry.reviewed_at
        case 'exact-duplicates':
          return conflictAnalysis.exactDuplicateIds.has(entry.id)
        case 'full-conflicts':
          return conflictAnalysis.fullFormConflictIds.has(entry.id)
        case 'abbreviation-conflicts':
          return conflictAnalysis.abbreviationConflictIds.has(entry.id)
        case 'alias-conflicts':
          return conflictAnalysis.aliasConflictIds.has(entry.id)
        case 'validated-mappings':
          return validatedMappingIds.has(entry.id)
        case 'stale-validations':
          return staleMappingIds.has(entry.id)
        case 'inactive':
          return !entry.active
        case 'all':
        default:
          return true
      }
    })
  }, [
    entries,
    reviewFilter,
    conflictAnalysis,
    validatedMappingIds,
    staleMappingIds,
  ])

  const selectedReviewRows = React.useMemo(
    () => reviewRows.filter((entry) => selectedReviewIds.has(entry.id)),
    [reviewRows, selectedReviewIds],
  )

  const allVisibleReviewSelected =
    reviewRows.length > 0 &&
    reviewRows.every((entry) => selectedReviewIds.has(entry.id))

  const issueLabelsFor = React.useCallback(
    (entry: AbbreviationRow) => {
      const labels: string[] = []

      if (!entry.category_id) labels.push('Uncategorised')
      if (entry.category?.name === 'Other / Review Required') labels.push('Review category')
      if (
        entry.category_source === 'auto' &&
        entry.category_confidence !== null &&
        entry.category_confidence < 70
      ) {
        labels.push(`Low confidence ${entry.category_confidence}%`)
      }
      if (entry.category_source === 'auto' && !entry.reviewed_at) labels.push('Unreviewed auto')
      if (conflictAnalysis.exactDuplicateIds.has(entry.id)) labels.push('Exact duplicate')
      if (conflictAnalysis.fullFormConflictIds.has(entry.id)) labels.push('Multiple abbreviation variants')
      if (conflictAnalysis.abbreviationConflictIds.has(entry.id)) labels.push('Multiple full forms')
      if (conflictAnalysis.aliasConflictIds.has(entry.id)) labels.push('Alias/search conflict')
      if (!entry.active) labels.push('Inactive')

      return labels
    },
    [conflictAnalysis],
  )

  const recentEntries = React.useMemo(
    () =>
      [...entries]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 5),
    [entries],
  )

  const categorySuggestion = React.useMemo(
    () =>
      suggestCategory(
        entryForm.full_form,
        entryForm.abbreviation,
        entryForm.aliases.split(',').map((value) => value.trim()).filter(Boolean),
      ),
    [entryForm.full_form, entryForm.abbreviation, entryForm.aliases],
  )


  const runAction = async (action: () => Promise<void>, successMessage: string) => {
    setBusy(true)
    setError('')
    try {
      await action()
      await loadAll()
      setNotice(successMessage)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The operation failed.')
    } finally {
      setBusy(false)
    }
  }

  const runCategorizationPreview = async () => {
    setBusy(true)
    setError('')
    try {
      const preview = await previewAutoCategorize()
      setCategoryPreview(preview)
      setNotice('Categorization preview ready. No database records were changed.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Categorization preview failed.')
    } finally {
      setBusy(false)
    }
  }

  const runAutoCategorize = async () => {
    const confirmed = window.confirm(
      'Auto categorize uncategorised records and records previously categorized by automation?\n\nManual categories will be preserved. Abbreviation and Full Form values will not be changed.',
    )
    if (!confirmed) return

    setBusy(true)
    setError('')
    try {
      const result = await autoCategorizeAbbreviations()
      setCategoryPreview(null)
      await loadAll()
      setNotice(
        `Auto categorization complete: ${result.auto_categorized} categorized, ${result.review_required} sent to review, ${result.manual_preserved} manual categories preserved.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto categorization failed.')
    } finally {
      setBusy(false)
    }
  }

  const toggleReviewSelection = (id: number) => {
    setSelectedReviewIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAllVisibleReviewRows = () => {
    setSelectedReviewIds((current) => {
      const next = new Set(current)
      if (allVisibleReviewSelected) {
        for (const entry of reviewRows) next.delete(entry.id)
      } else {
        for (const entry of reviewRows) next.add(entry.id)
      }
      return next
    })
  }

  const markSelectedReviewed = async () => {
    const ids = selectedReviewRows.map((entry) => entry.id)
    if (!ids.length) return

    if (!window.confirm(
      `Mark ${ids.length} selected record(s) as reviewed?\n\nTheir current category will be locked as Manual and future auto-categorization will preserve it.`,
    )) return

    await runAction(
      () => markAbbreviationsReviewed(ids),
      `${ids.length} record(s) marked reviewed and locked as Manual.`,
    )
    setSelectedReviewIds(new Set())
  }

  const applySelectedCategory = async () => {
    const ids = selectedReviewRows.map((entry) => entry.id)
    if (!ids.length || !bulkCategoryId) return

    const category = categories.find((item) => item.id === Number(bulkCategoryId))
    if (!category) {
      setError('Select a valid category.')
      return
    }

    if (!window.confirm(
      `Apply "${category.name}" to ${ids.length} selected record(s)?\n\nThis changes category metadata only and marks those records as manually reviewed.`,
    )) return

    await runAction(
      () => bulkAssignAbbreviationCategory(ids, category.id),
      `${ids.length} record(s) moved to ${category.name} and marked reviewed.`,
    )
    setSelectedReviewIds(new Set())
  }

  const setSelectedActive = async (active: boolean) => {
    const ids = selectedReviewRows.map((entry) => entry.id)
    if (!ids.length) return

    await runAction(
      () => bulkSetAbbreviationActive(ids, active),
      `${ids.length} record(s) ${active ? 'activated' : 'deactivated'}.`,
    )
    setSelectedReviewIds(new Set())
  }

  const markMappingGroupValid = async (group: MappingReviewGroup) => {
    const label = group.kind === 'full_variants'
      ? 'valid abbreviation variant'
      : 'valid multi-mapping'

    const displayKey = group.kind === 'full_variants'
      ? group.rows[0]?.full_form ?? group.key
      : group.rows[0]?.abbreviation ?? group.key

    if (!window.confirm(
      `Mark "${displayKey}" as a ${label}?\n\nAll current Full Form ↔ Abbreviation mappings in this group will be preserved. If the group changes later, validation becomes stale and the warning returns automatically.`,
    )) return

    await runAction(
      () => upsertMappingValidation({
        validation_type: group.kind,
        group_key: group.key,
        group_signature: group.signature,
        record_ids: group.rows.map((row) => row.id),
      }),
      group.kind === 'full_variants'
        ? 'Abbreviation variant group validated.'
        : 'Multi-mapping group validated.',
    )
  }

  const revokeMappingGroupValidation = async (group: MappingReviewGroup) => {
    if (!group.validation) {
      setError('Saved validation metadata was not found for this group.')
      return
    }

    const displayKey = group.kind === 'full_variants'
      ? group.rows[0]?.full_form ?? group.key
      : group.rows[0]?.abbreviation ?? group.key

    const message = group.status === 'stale'
      ? `Remove the stale validation for "${displayKey}"?\n\nThe mapping records themselves will not be changed.`
      : `Revoke validation for "${displayKey}"?\n\nThe mapping records themselves will not be changed and this group will return to the unresolved review queue.`

    if (!window.confirm(message)) return

    await runAction(
      () => deleteMappingValidation(group.kind, group.key),
      group.status === 'stale'
        ? 'Stale validation removed.'
        : 'Mapping validation revoked.',
    )
  }

  const exportSelectedReviewRows = () => {
    if (!selectedReviewRows.length) return

    const payload = {
      exported_at: new Date().toISOString(),
      purpose: 'Mil Abbr Admin Review Selection',
      count: selectedReviewRows.length,
      records: selectedReviewRows.map((entry) => ({
        id: entry.id,
        full_form: entry.full_form,
        abbreviation: entry.abbreviation,
        category: entry.category?.name ?? null,
        category_source: entry.category_source,
        category_confidence: entry.category_confidence,
        reviewed_at: entry.reviewed_at,
        active: entry.active,
        aliases: entry.aliases,
        search_terms: entry.search_terms,
        issues: issueLabelsFor(entry),
      })),
    }

    downloadBlob(
      JSON.stringify(payload, null, 2),
      'application/json',
      `milabbr-review-selection-${selectedReviewRows.length}.json`,
    )
    setNotice(`${selectedReviewRows.length} selected review record(s) exported.`)
  }

  const downloadBlob = (content: string, type: string, filename: string) => {
    const blob = new Blob([content], { type })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
  }

  const csvCell = (value: unknown) => {
    const text = Array.isArray(value)
      ? value.join(' | ')
      : value === null || value === undefined
        ? ''
        : String(value)
    return `"${text.replace(/"/g, '""')}"`
  }

  const downloadRelease = async (release: ReleaseRow, format: 'json' | 'csv') => {
    if (!release.snapshot_available) {
      setError('This legacy release was created before snapshot archiving, so its exact old database cannot be reconstructed.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const snapshot = await fetchReleaseSnapshot(release.id)

      if (format === 'json') {
        downloadBlob(
          JSON.stringify(snapshot, null, 2),
          'application/json',
          `milabbr-db-v${release.version}.json`,
        )
      } else {
        const headers = [
          'Full Form',
          'Abbreviation',
          'Category',
          'Category Source',
          'Category Confidence',
          'Aliases',
          'Search Terms',
          'Notes',
          'Priority',
          'Active',
        ]
        const rows = snapshot.records.map((record) => [
          record.full_form,
          record.abbreviation,
          record.category,
          record.category_source,
          record.category_confidence,
          record.aliases,
          record.search_terms,
          record.notes,
          record.priority,
          record.active,
        ])
        const csv = [
          headers.map(csvCell).join(','),
          ...rows.map((row) => row.map(csvCell).join(',')),
        ].join('\n')

        downloadBlob(
          csv,
          'text/csv;charset=utf-8',
          `milabbr-db-v${release.version}.csv`,
        )
      }

      setNotice(`Database v${release.version} ${format.toUpperCase()} downloaded.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Release download failed.')
    } finally {
      setBusy(false)
    }
  }

  const openAddEntry = () => {
    setEditingEntry(null)
    setEntryForm({
      ...emptyAbbreviationForm,
      category_id: '',
    })
    setEntryEditorOpen(true)
  }

  const openEditEntry = (entry: AbbreviationRow) => {
    setEditingEntry(entry)
    setEntryForm({
      abbreviation: entry.abbreviation,
      full_form: entry.full_form,
      category_id: entry.category_id ? String(entry.category_id) : '',
      aliases: entry.aliases.join(', '),
      notes: entry.notes ?? '',
      priority: String(entry.priority),
      active: entry.active,
    })
    setEntryEditorOpen(true)
  }

  const saveEntry = async () => {
    const abbreviation = entryForm.abbreviation.trim()
    const fullForm = entryForm.full_form.trim()
    if (!abbreviation || !fullForm) {
      setError('Abbreviation and full form are required.')
      return
    }

    const payload = {
      abbreviation,
      full_form: fullForm,
      category_id: entryForm.category_id ? Number(entryForm.category_id) : null,
      aliases: entryForm.aliases.split(',').map(v => v.trim()).filter(Boolean),
      notes: entryForm.notes.trim() || null,
      priority: Number(entryForm.priority) || 0,
      active: entryForm.active,
    }

    if (editingEntry) {
      await runAction(
        () => updateAbbreviation(editingEntry.id, payload),
        'Abbreviation updated in Supabase.',
      )
    } else {
      await runAction(
        () => createAbbreviation(payload),
        'Abbreviation added to Supabase.',
      )
    }
    setEntryEditorOpen(false)
  }

  const removeEntry = async (entry: AbbreviationRow) => {
    if (!window.confirm(`Delete "${entry.full_form} (${entry.abbreviation})"?`)) return
    await runAction(() => deleteAbbreviation(entry.id), 'Abbreviation deleted.')
  }

  const openAddCategory = () => {
    setEditingCategory(null)
    setCategoryForm({
      ...emptyCategoryForm,
      sort_order: String((categories.length + 1) * 10),
    })
    setCategoryEditorOpen(true)
  }

  const openEditCategory = (category: CategoryRow) => {
    setEditingCategory(category)
    setCategoryForm({
      name: category.name,
      description: category.description ?? '',
      sort_order: String(category.sort_order),
      active: category.active,
    })
    setCategoryEditorOpen(true)
  }

  const saveCategory = async () => {
    const name = categoryForm.name.trim()
    if (!name) {
      setError('Category name is required.')
      return
    }

    const payload = {
      name,
      description: categoryForm.description.trim() || null,
      sort_order: Number(categoryForm.sort_order) || 0,
      active: categoryForm.active,
    }

    if (editingCategory) {
      await runAction(
        () => updateCategory(editingCategory.id, payload),
        'Category updated.',
      )
    } else {
      await runAction(
        () => createCategory(payload),
        'Category created.',
      )
    }
    setCategoryEditorOpen(false)
  }

  const removeCategory = async (category: CategoryRow) => {
    const affected = entries.filter((entry) => entry.category_id === category.id).length
    const message = affected
      ? `Delete "${category.name}"? ${affected} abbreviation(s) will become uncategorised.`
      : `Delete "${category.name}"?`
    if (!window.confirm(message)) return
    await runAction(() => deleteCategory(category.id), 'Category deleted.')
  }

  const exportJson = () => {
    const payload = {
      version: releases[0]?.version ?? 'unpublished',
      exported_at: new Date().toISOString(),
      records: entries.map((entry) => ({
        abbreviation: entry.abbreviation,
        full_form: entry.full_form,
        category: entry.category?.name ?? null,
        category_source: entry.category_source ?? 'manual',
        category_confidence: entry.category_confidence ?? null,
        aliases: entry.aliases,
        search_terms: entry.search_terms,
        notes: entry.notes,
        priority: entry.priority,
        active: entry.active,
      })),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `milabbr-db-${payload.version}.json`
    link.click()
    URL.revokeObjectURL(url)
    setNotice('Database JSON exported.')
  }

  const importJson = async (file: File) => {
    setBusy(true)
    setError('')
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const raw = Array.isArray(parsed) ? parsed : parsed.records
      if (!Array.isArray(raw)) throw new Error('Invalid JSON: records array not found.')

      const normalized = raw.map((record: any) => ({
        abbreviation: String(record.abbreviation ?? record.abbr ?? '').trim(),
        full_form: String(record.full_form ?? record.fullForm ?? record.full ?? '').trim(),
        category: record.category ? String(record.category).trim() : undefined,
        aliases: Array.isArray(record.aliases) ? record.aliases.map(String) : [],
        search_terms: Array.isArray(record.search_terms)
          ? record.search_terms.map(String)
          : Array.isArray(record.terms)
            ? record.terms.map(String)
            : [],
        notes: record.notes ? String(record.notes) : undefined,
        priority: Number(record.priority) || 0,
        active: record.active !== false,
      }))

      const imported = await importAbbreviationRecords(normalized)
      await loadAll()
      setNotice(
        `Import complete: ${imported.inserted} added, ${imported.updated} updated, ${imported.skipped} skipped.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.')
    } finally {
      setBusy(false)
    }
  }

  const createRelease = async () => {
    const blockingIssues: string[] = []
    if (uncategorisedCount) blockingIssues.push(`${uncategorisedCount} uncategorised record(s)`)
    if (reviewQueueCount) blockingIssues.push(`${reviewQueueCount} record(s) in the review queue`)
    if (conflictAnalysis.exactDuplicateGroups.size) {
      blockingIssues.push(`${conflictAnalysis.exactDuplicateGroups.size} exact duplicate group(s)`)
    }
    if (conflictAnalysis.fullFormConflictGroups.size) {
      blockingIssues.push(`${conflictAnalysis.fullFormConflictGroups.size} unresolved abbreviation variant group(s)`)
    }
    if (conflictAnalysis.abbreviationConflictGroups.size) {
      blockingIssues.push(`${conflictAnalysis.abbreviationConflictGroups.size} unresolved multi-mapping group(s)`)
    }
    if (conflictAnalysis.aliasConflictGroups.size) {
      blockingIssues.push(`${conflictAnalysis.aliasConflictGroups.size} unresolved alias/search overlap group(s)`)
    }
    if (staleValidationCount) {
      blockingIssues.push(`${staleValidationCount} stale mapping validation(s)`)
    }

    if (blockingIssues.length) {
      const proceed = window.confirm(
        `Database quality check found:\n\n• ${blockingIssues.join('\n• ')}\n\nYou can still publish, but reviewing these items first is recommended.\n\nContinue publishing?`,
      )
      if (!proceed) {
        setSection('review')
        return
      }
    }

    const currentVersion = releases.find((release) => release.published)?.version
    const version = window.prompt('New database version', nextPatchVersion(currentVersion))
    if (!version?.trim()) return
    const notes = window.prompt('Release note (optional)', 'Database update') ?? ''

    const normalizedVersion = version.trim()
    const snapshot = buildReleaseSnapshot(normalizedVersion, entries, categories)

    await runAction(
      () => publishRelease({
        version: normalizedVersion,
        notes,
        record_count: activeCount,
        snapshot,
      }),
      `Database v${normalizedVersion} published with archived snapshot.`,
    )
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-logo">Ab</div>
          <div>
            <strong>Mil Abbr</strong>
            <span>Admin Console</span>
          </div>
        </div>

        <nav className="admin-nav">
          <button className={section === 'dashboard' ? 'active' : ''} onClick={() => setSection('dashboard')}>
            <Home20Regular /> Dashboard
          </button>
          <button className={section === 'dictionary' ? 'active' : ''} onClick={() => setSection('dictionary')}>
            <Search20Regular /> Dictionary
          </button>
          <button className={section === 'review' ? 'active' : ''} onClick={() => setSection('review')}>
            <Edit20Regular /> Review Center
          </button>
          <button className={section === 'categories' ? 'active' : ''} onClick={() => setSection('categories')}>
            <Settings20Regular /> Categories
          </button>
          <button className={section === 'releases' ? 'active' : ''} onClick={() => setSection('releases')}>
            <Checkmark20Regular /> Releases
          </button>
        </nav>

        <div className="admin-sidebar-footer">
          <span>Supabase PostgreSQL</span>
          <span>RLS protected</span>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <Text size={500} weight="semibold">
              {section === 'dashboard' && 'Dashboard'}
              {section === 'dictionary' && 'Dictionary'}
              {section === 'review' && 'Review Center'}
              {section === 'categories' && 'Categories'}
              {section === 'releases' && 'Database Releases'}
            </Text>
            <Text size={200} className="admin-subtitle">
              Live Supabase database • Admin-only write access
            </Text>
          </div>

          <div className="admin-top-actions">
            <div className="admin-identity">
              <span>{adminEmail}</span>
              <small>{adminRole}</small>
            </div>
            <Button appearance="subtle" icon={<SignOut20Regular />} onClick={() => void onLogout()}>
              Sign out
            </Button>

            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void importJson(file)
                event.currentTarget.value = ''
              }}
            />

            <Button appearance="secondary" icon={<ArrowUpload20Regular />} disabled={busy} onClick={() => importRef.current?.click()}>
              Import
            </Button>
            <Button appearance="secondary" icon={<ArrowDownload20Regular />} disabled={busy || loading} onClick={exportJson}>
              Export
            </Button>

            {section === 'categories' ? (
              <Button appearance="primary" icon={<Add20Regular />} disabled={busy} onClick={openAddCategory}>
                Add category
              </Button>
            ) : section === 'review' || section === 'releases' ? null : (
              <Button appearance="primary" icon={<Add20Regular />} disabled={busy} onClick={openAddEntry}>
                Add abbreviation
              </Button>
            )}
          </div>
        </header>

        <div className="admin-content">
          {error && (
            <div className="admin-error-banner">
              <b>Database error</b>
              <span>{error}</span>
              <button type="button" onClick={() => setError('')}><Dismiss20Regular /></button>
            </div>
          )}

          {loading ? (
            <div className="admin-loading">
              <Spinner size="medium" />
              <span>Loading Supabase database…</span>
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <>
                  <section className="metric-grid">
                    <div className="metric-card"><span>Total records</span><strong>{entries.length}</strong><small>Supabase abbreviation rows</small></div>
                    <div className="metric-card"><span>Active</span><strong>{activeCount}</strong><small>Visible to Mil Abbr users</small></div>
                    <div className="metric-card"><span>Needs review</span><strong>{reviewQueueCount}</strong><small>Auto confidence below 70%, review category or uncategorised</small></div>
                    <div className="metric-card"><span>Database version</span><strong>{releases[0]?.version ?? '—'}</strong><small>{releases[0]?.snapshot_available ? 'Archived snapshot available' : releases[0] ? 'Legacy release' : 'Not published yet'}</small></div>
                  </section>

                  <section className="admin-panel">
                    <div className="panel-head">
                      <div><h3>Database health</h3><p>Connected to Supabase with Row Level Security.</p></div>
                      <span className="health-pill">Connected</span>
                    </div>
                    <div className="health-grid">
                      <div><span>Active records</span><b>{activeCount}</b></div>
                      <div><span>Inactive records</span><b>{entries.length - activeCount}</b></div>
                      <div><span>Reviewed records</span><b>{reviewedCount}</b></div>
                      <div><span>Exact duplicate groups</span><b>{conflictAnalysis.exactDuplicateGroups.size}</b></div>
                    </div>
                  </section>

                  <section className="admin-panel">
                    <div className="panel-head">
                      <div><h3>Recently updated</h3><p>Newest changes from the live database.</p></div>
                      <Button appearance="subtle" onClick={() => setSection('dictionary')}>View all</Button>
                    </div>
                    <div className="compact-table">
                      {recentEntries.map((entry) => (
                        <div className="compact-row" key={entry.id}>
                          <b>{entry.full_form}</b>
                          <span>{entry.abbreviation}</span>
                          <span>{entry.category?.name ?? 'Uncategorised'}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {section === 'dictionary' && (
                <section className="admin-panel dictionary-panel">
                  <div className="dictionary-tools">
                    <Input className="admin-search" value={query} onChange={(_, data) => setQuery(data.value)} contentBefore={<Search20Regular />} placeholder="Search full form, abbreviation or alias..." />
                    <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                      <option>All categories</option>
                      <option>Needs review (&lt;70%)</option>
                      <option>Auto-categorized</option>
                      <option>Manual categories</option>
                      <option>Uncategorised</option>
                      {categories.map((category) => <option key={category.id}>{category.name}</option>)}
                    </select>
                    <select
                      className="admin-sort-select"
                      value={sort}
                      onChange={(event) => setSort(event.target.value as AbbreviationSort)}
                      aria-label="Sort dictionary"
                    >
                      <option value="full-asc">Full Form A–Z</option>
                      <option value="full-desc">Full Form Z–A</option>
                      <option value="abbr-asc">Abbreviation A–Z</option>
                      <option value="abbr-desc">Abbreviation Z–A</option>
                      <option value="updated-desc">Recently updated</option>
                      <option value="updated-asc">Oldest updated</option>
                    </select>
                    <span className="dictionary-count">{filteredEntries.length} records</span>
                  </div>

                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Full form</th><th>Abbreviation</th><th>Category</th><th>Status</th><th>Updated</th><th className="action-col">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td><b>{entry.full_form}</b></td>
                            <td>{entry.abbreviation}</td>
                            <td>
                              <div className="category-cell">
                                <span>{entry.category?.name ?? '—'}</span>
                                {entry.category_id && (
                                  <small className={`category-origin ${entry.category_source === 'auto' ? 'auto' : 'manual'}`}>
                                    {entry.category_source === 'auto' ? `Auto${entry.category_confidence ? ` ${entry.category_confidence}%` : ''}` : 'Manual'}
                                  </small>
                                )}
                              </div>
                            </td>
                            <td><span className={entry.active ? 'status active' : 'status inactive'}>{entry.active ? 'Active' : 'Inactive'}</span></td>
                            <td>{new Date(entry.updated_at).toLocaleDateString()}</td>
                            <td className="table-actions">
                              <button onClick={() => openEditEntry(entry)} aria-label="Edit"><Edit20Regular /></button>
                              <button onClick={() => void removeEntry(entry)} aria-label="Delete"><Delete20Regular /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {section === 'review' && (
                <>
                  <section className="metric-grid review-metric-grid">
                    <button type="button" className="metric-card review-metric-button" onClick={() => setReviewFilter('all')}>
                      <span>Total records</span><strong>{entries.length}</strong><small>All database rows</small>
                    </button>
                    <button type="button" className="metric-card review-metric-button" onClick={() => setReviewFilter('unreviewed-auto')}>
                      <span>Unreviewed auto</span><strong>{unreviewedAutoCount}</strong><small>Auto category not manually confirmed</small>
                    </button>
                    <button type="button" className="metric-card review-metric-button" onClick={() => setReviewFilter('needs-review')}>
                      <span>Needs review</span><strong>{reviewQueueCount}</strong><small>Low confidence, uncategorised or review bucket</small>
                    </button>
                    <button type="button" className="metric-card review-metric-button" onClick={() => setReviewFilter('exact-duplicates')}>
                      <span>Exact duplicates</span><strong>{conflictAnalysis.exactDuplicateGroups.size}</strong><small>Duplicate Full Form + abbreviation groups</small>
                    </button>
                  </section>

                  <section className="admin-panel quality-panel">
                    <div className="panel-head">
                      <div>
                        <h3>Database quality</h3>
                        <p>Detection only. Nothing is automatically deleted or rewritten.</p>
                      </div>
                      <span className={qualityHasWarnings ? 'quality-pill warning' : 'quality-pill ready'}>
                        {qualityHasWarnings ? 'Review recommended' : 'Release ready'}
                      </span>
                    </div>

                    {qualityBreakdown.length > 0 && (
                      <div className="quality-breakdown">
                        <b>Open issues:</b>
                        <span>{qualityBreakdown.join(' · ')}</span>
                      </div>
                    )}

                    <div className="quality-grid">
                      <button type="button" onClick={() => setReviewFilter('full-conflicts')}>
                        <span>Multiple Abbreviation Variants</span>
                        <b>{conflictAnalysis.fullFormConflictGroups.size}</b>
                        <small>Same Full Form with multiple abbreviations</small>
                      </button>
                      <button type="button" onClick={() => setReviewFilter('abbreviation-conflicts')}>
                        <span>Multiple Full Forms</span>
                        <b>{conflictAnalysis.abbreviationConflictGroups.size}</b>
                        <small>Same abbreviation mapped to multiple Full Forms</small>
                      </button>
                      <button type="button" onClick={() => setReviewFilter('alias-conflicts')}>
                        <span>Alias / search conflicts</span>
                        <b>{conflictAnalysis.aliasConflictGroups.size}</b>
                        <small>Same alias/search term used by multiple records</small>
                      </button>
                      <button type="button" onClick={() => setReviewFilter('inactive')}>
                        <span>Inactive</span>
                        <b>{entries.length - activeCount}</b>
                        <small>Hidden from normal Mil Abbr users</small>
                      </button>
                      <div>
                        <span>Reviewed</span>
                        <b>{reviewedCount}</b>
                        <small>Manually confirmed records</small>
                      </div>
                      <div>
                        <span>Manual categories</span>
                        <b>{manualCategoryCount}</b>
                        <small>Protected from auto-categorization</small>
                      </div>
                      <button type="button" onClick={() => setReviewFilter('validated-mappings')}>
                        <span>Validated mappings</span>
                        <b>{validatedMappingGroupCount}</b>
                        <small>Approved variants / multi-mappings hidden from warnings</small>
                      </button>
                      <button type="button" onClick={() => setReviewFilter('stale-validations')}>
                        <span>Stale validations</span>
                        <b>{staleValidationCount}</b>
                        <small>Approved mapping changed after validation</small>
                      </button>
                    </div>
                  </section>

                  <section className="admin-panel review-center-panel">
                    <div className="panel-head review-panel-head">
                      <div>
                        <h3>Review queue</h3>
                        <p>Select records to confirm, recategorize, activate/deactivate or export. MBBL Full Form and abbreviation are not changed by bulk actions.</p>
                      </div>
                      <span className="dictionary-count">{reviewRows.length} shown</span>
                    </div>

                    <div className="review-toolbar">
                      <select value={reviewFilter} onChange={(event) => setReviewFilter(event.target.value as ReviewFilter)}>
                        <option value="all">All records</option>
                        <option value="needs-review">Needs review (&lt;70%)</option>
                        <option value="unreviewed-auto">Unreviewed auto</option>
                        <option value="exact-duplicates">Exact duplicates</option>
                        <option value="full-conflicts">Multiple Abbreviation Variants</option>
                        <option value="abbreviation-conflicts">Multiple Full Forms</option>
                        <option value="alias-conflicts">Alias / search conflicts</option>
                        <option value="validated-mappings">Validated mappings</option>
                        <option value="stale-validations">Stale validations</option>
                        <option value="inactive">Inactive</option>
                      </select>

                      <select value={bulkCategoryId} onChange={(event) => setBulkCategoryId(event.target.value)}>
                        <option value="">Bulk category…</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                      </select>

                      <Button size="small" appearance="secondary" disabled={busy || !selectedReviewRows.length || !bulkCategoryId} onClick={() => void applySelectedCategory()}>
                        Apply category
                      </Button>
                      <Button size="small" appearance="primary" disabled={busy || !selectedReviewRows.length} onClick={() => void markSelectedReviewed()}>
                        Mark reviewed
                      </Button>
                      <Button size="small" appearance="secondary" disabled={busy || !selectedReviewRows.length} onClick={() => void setSelectedActive(true)}>
                        Activate
                      </Button>
                      <Button size="small" appearance="secondary" disabled={busy || !selectedReviewRows.length} onClick={() => void setSelectedActive(false)}>
                        Deactivate
                      </Button>
                      <Button size="small" appearance="secondary" disabled={!selectedReviewRows.length} onClick={exportSelectedReviewRows}>
                        Export selected
                      </Button>

                      <span className="review-selection-count">{selectedReviewRows.length} selected</span>
                    </div>

                    {['full-conflicts', 'abbreviation-conflicts', 'validated-mappings', 'stale-validations'].includes(reviewFilter) && (
                      <div className="mapping-review-tools">
                        <Input
                          value={mappingGroupQuery}
                          onChange={(_, data) => setMappingGroupQuery(data.value)}
                          contentBefore={<Search20Regular />}
                          placeholder="Search mapping groups, Full Forms, abbreviations, aliases…"
                        />
                        <span>
                          {mappingReviewGroups.length} group{mappingReviewGroups.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    )}

                    {mappingReviewGroups.length > 0 && (
                      <div className="mapping-group-list">
                        {mappingReviewGroups.map((group) => {
                          const fullVariant = group.kind === 'full_variants'
                          const title = fullVariant
                            ? group.rows[0]?.full_form ?? group.key
                            : group.rows[0]?.abbreviation ?? group.key
                          const validatedAt = group.validation?.validated_at
                            ? new Date(group.validation.validated_at).toLocaleString()
                            : null

                          return (
                            <article
                              className={`mapping-group-card ${group.status}`}
                              key={`${group.kind}:${group.key}:${group.status}`}
                            >
                              <div className="mapping-group-head">
                                <div>
                                  <div className="mapping-group-title-line">
                                    <span className="mapping-group-kind">
                                      {fullVariant ? 'Multiple Abbreviation Variants' : 'Multiple Full Forms'}
                                    </span>
                                    {group.status === 'validated' && (
                                      <span className="mapping-validation-pill valid">Validated</span>
                                    )}
                                    {group.status === 'stale' && (
                                      <span className="mapping-validation-pill stale">Validation outdated</span>
                                    )}
                                  </div>
                                  <h4>{title}</h4>
                                  <small>
                                    {group.rows.length} current record{group.rows.length === 1 ? '' : 's'}
                                    {validatedAt ? ` · validated ${validatedAt}` : ''}
                                  </small>
                                </div>

                                <div className="mapping-group-actions">
                                  {group.status === 'unresolved' ? (
                                    <Button
                                      size="small"
                                      appearance="primary"
                                      disabled={busy}
                                      onClick={() => void markMappingGroupValid(group)}
                                    >
                                      {fullVariant ? 'Mark as Valid Variant' : 'Mark as Valid Multi-Mapping'}
                                    </Button>
                                  ) : (
                                    <Button
                                      size="small"
                                      appearance="secondary"
                                      disabled={busy}
                                      onClick={() => void revokeMappingGroupValidation(group)}
                                    >
                                      {group.status === 'stale' ? 'Remove stale validation' : 'Revoke validation'}
                                    </Button>
                                  )}
                                </div>
                              </div>

                              <div className="mapping-group-rows">
                                {group.rows.length > 0 ? group.rows.map((row) => (
                                  <div className="mapping-group-row" key={row.id}>
                                    <div>
                                      <b>{row.full_form}</b>
                                      {(row.aliases.length > 0 || row.search_terms.length > 0) && (
                                        <small className="mapping-group-subtext">
                                          {[...row.aliases.slice(0, 2), ...row.search_terms.slice(0, 2)].join(' · ')}
                                        </small>
                                      )}
                                    </div>
                                    <span>{row.abbreviation}</span>
                                    <small>{row.category?.name ?? 'Uncategorised'}</small>
                                    <div className="mapping-row-actions" aria-label={`Actions for ${row.full_form}`}>
                                      <button
                                        type="button"
                                        className="mapping-row-action"
                                        title="Edit record"
                                        aria-label={`Edit ${row.full_form}`}
                                        onClick={() => openEditEntry(row)}
                                      >
                                        <Edit20Regular />
                                      </button>
                                      <button
                                        type="button"
                                        className="mapping-row-action"
                                        title={row.active ? 'Deactivate record' : 'Activate record'}
                                        aria-label={`${row.active ? 'Deactivate' : 'Activate'} ${row.full_form}`}
                                        disabled={busy}
                                        onClick={() => void runAction(
                                          () => bulkSetAbbreviationActive([row.id], !row.active),
                                          `${row.full_form} ${row.active ? 'deactivated' : 'activated'}.`,
                                        )}
                                      >
                                        {row.active ? <EyeOff20Regular /> : <Eye20Regular />}
                                      </button>
                                      <button
                                        type="button"
                                        className="mapping-row-action danger"
                                        title="Delete record"
                                        aria-label={`Delete ${row.full_form}`}
                                        disabled={busy}
                                        onClick={() => void removeEntry(row)}
                                      >
                                        <Delete20Regular />
                                      </button>
                                    </div>
                                  </div>
                                )) : (
                                  <div className="mapping-group-empty">
                                    No current records match this saved validation key.
                                  </div>
                                )}
                              </div>
                            </article>
                          )
                        })}
                      </div>
                    )}

                    {['full-conflicts', 'abbreviation-conflicts', 'validated-mappings', 'stale-validations'].includes(reviewFilter) &&
                      mappingReviewGroups.length === 0 && (
                        <div className="mapping-group-empty standalone">
                          {mappingGroupQuery.trim()
                            ? 'No mapping groups match this search.'
                            : 'No mapping groups in this review filter.'}
                        </div>
                      )}

                    <div className="data-table-wrap review-table-wrap">
                      <table className="data-table review-table">
                        <thead>
                          <tr>
                            <th className="review-checkbox-col">
                              <input
                                type="checkbox"
                                aria-label="Select all visible review records"
                                checked={allVisibleReviewSelected}
                                onChange={toggleAllVisibleReviewRows}
                              />
                            </th>
                            <th>Full form</th>
                            <th>Abbreviation</th>
                            <th>Category</th>
                            <th>Issues</th>
                            <th>Review status</th>
                            <th className="action-col">Edit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reviewRows.map((entry) => {
                            const issues = issueLabelsFor(entry)
                            return (
                              <tr key={entry.id}>
                                <td className="review-checkbox-col">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${entry.full_form}`}
                                    checked={selectedReviewIds.has(entry.id)}
                                    onChange={() => toggleReviewSelection(entry.id)}
                                  />
                                </td>
                                <td>
                                  <b>{entry.full_form}</b>
                                  {entry.aliases.length > 0 && <small className="review-row-subtext">Aliases: {entry.aliases.slice(0, 3).join(', ')}</small>}
                                </td>
                                <td>{entry.abbreviation}</td>
                                <td>
                                  <div className="category-cell">
                                    <span>{entry.category?.name ?? '—'}</span>
                                    {entry.category_id && (
                                      <small className={`category-origin ${entry.category_source === 'auto' ? 'auto' : 'manual'}`}>
                                        {entry.category_source === 'auto'
                                          ? `Auto${entry.category_confidence ? ` ${entry.category_confidence}%` : ''}`
                                          : 'Manual'}
                                      </small>
                                    )}
                                  </div>
                                </td>
                                <td>
                                  <div className="review-issue-list">
                                    {issues.length
                                      ? issues.map((issue) => <span key={issue}>{issue}</span>)
                                      : <span className="review-no-issue">No detected issue</span>}
                                  </div>
                                </td>
                                <td>
                                  {entry.reviewed_at
                                    ? <span className="reviewed-pill">Reviewed</span>
                                    : <span className="unreviewed-pill">Not reviewed</span>}
                                </td>
                                <td className="table-actions">
                                  <button onClick={() => openEditEntry(entry)} aria-label="Edit record"><Edit20Regular /></button>
                                </td>
                              </tr>
                            )
                          })}

                          {!reviewRows.length && (
                            <tr>
                              <td colSpan={7}>
                                <div className="empty-admin-state inline">
                                  <h3>No records in this review filter</h3>
                                  <p>Choose another quality filter or return to the full database.</p>
                                </div>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}

              {section === 'categories' && (
                <>
                  <section className="admin-panel category-automation-panel">
                    <div className="panel-head">
                      <div>
                        <h3>Automatic categorization</h3>
                        <p>Preview first. Applying changes category metadata only; Full Form, abbreviation, aliases and MBBL data are never changed.</p>
                      </div>
                      <div className="auto-category-actions">
                        <Button appearance="secondary" disabled={busy} onClick={() => void runCategorizationPreview()}>
                          Preview changes
                        </Button>
                        <Button appearance="primary" disabled={busy || !categoryPreview} onClick={() => void runAutoCategorize()}>
                          Apply categories
                        </Button>
                      </div>
                    </div>
                    <div className="auto-category-stats">
                      <div><span>Uncategorised</span><b>{uncategorisedCount}</b></div>
                      <div><span>Needs review (&lt;70%)</span><b>{reviewQueueCount}</b></div>
                      <div><span>Manual categories</span><b>{entries.filter((entry) => entry.category_id && entry.category_source !== 'auto').length}</b></div>
                      <div><span>Auto categories</span><b>{entries.filter((entry) => entry.category_source === 'auto').length}</b></div>
                    </div>

                    {categoryPreview && (
                      <div className="categorization-preview">
                        <div className="preview-summary">
                          <div><span>Eligible for re-evaluation</span><b>{categoryPreview.eligible}</b></div>
                          <div><span>Manual preserved</span><b>{categoryPreview.manual_preserved}</b></div>
                          <div><span>Preview review category</span><b>{categoryPreview.review_required}</b></div>
                          <div><span>Preview below 70%</span><b>{categoryPreview.low_confidence}</b></div>
                        </div>

                        <div className="preview-distribution">
                          <div className="preview-distribution-head">
                            <b>Preview distribution</b>
                            <span>No data has been written yet.</span>
                          </div>
                          <div className="preview-category-grid">
                            {(Object.entries(categoryPreview.distribution) as Array<[string, number]>)
                              .sort(([, a], [, b]) => b - a)
                              .map(([name, count]) => (
                                <div key={name}>
                                  <span>{name}</span>
                                  <b>{count}</b>
                                </div>
                              ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="category-admin-grid">
                  {categories.map((category) => {
                    const count = entries.filter((entry) => entry.category_id === category.id).length
                    return (
                      <div className="category-admin-card" key={category.id}>
                        <button
                          type="button"
                          className="category-card-main"
                          onClick={() => { setCategoryFilter(category.name); setSection('dictionary') }}
                        >
                          <div>
                            <strong>{category.name}</strong>
                            <span>{count} records</span>
                            {category.description && <small>{category.description}</small>}
                          </div>
                          <span className={category.active ? 'status active' : 'status inactive'}>
                            {category.active ? 'Active' : 'Inactive'}
                          </span>
                        </button>
                        <div className="category-card-actions">
                          <button type="button" aria-label="Edit category" onClick={() => openEditCategory(category)}><Edit20Regular /></button>
                          <button type="button" aria-label="Delete category" onClick={() => void removeCategory(category)}><Delete20Regular /></button>
                        </div>
                      </div>
                    )
                  })}

                  {!categories.length && (
                    <div className="empty-admin-state">
                      <h3>No categories yet</h3>
                      <p>Create your first category, then add abbreviations.</p>
                      <Button appearance="primary" icon={<Add20Regular />} onClick={openAddCategory}>Add category</Button>
                    </div>
                  )}
                  </section>
                </>
              )}

              {section === 'releases' && (
                <section className="admin-panel">
                  <div className="panel-head">
                    <div><h3>Version history</h3><p>Each publish creates a database release record.</p></div>
                    <Button appearance="primary" disabled={busy} onClick={() => void createRelease()}>Publish new version</Button>
                  </div>

                  <div className="release-list">
                    {releases.map((release, index) => (
                      <div className="release-row release-row-step28" key={release.id}>
                        <div className="release-version">v{release.version}</div>
                        <div className="release-description">
                          <b>{index === 0 ? 'Latest release' : 'Previous release'}</b>
                          <span>{release.notes || 'No release note'}</span>
                          {!release.snapshot_available && (
                            <small>Legacy release — exact snapshot was not archived.</small>
                          )}
                        </div>
                        <div className="release-meta">
                          <span>{release.record_count} records</span>
                          <span>{new Date(release.published_at ?? release.created_at).toLocaleDateString()}</span>
                        </div>
                        <div className="release-download-actions">
                          <Button
                            size="small"
                            appearance="secondary"
                            disabled={busy || !release.snapshot_available}
                            onClick={() => void downloadRelease(release, 'json')}
                          >
                            JSON
                          </Button>
                          <Button
                            size="small"
                            appearance="secondary"
                            disabled={busy || !release.snapshot_available}
                            onClick={() => void downloadRelease(release, 'csv')}
                          >
                            CSV
                          </Button>
                        </div>
                      </div>
                    ))}
                    {!releases.length && (
                      <div className="empty-admin-state inline">
                        <h3>No releases yet</h3>
                        <p>Publish the first database version when your initial data is ready.</p>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {busy && <div className="admin-busy-indicator"><Spinner size="tiny" /><span>Saving…</span></div>}
      {notice && <div className="admin-toast">{notice}</div>}

      {entryEditorOpen && (
        <div className="editor-backdrop">
          <div className="editor-dialog">
            <div className="editor-head">
              <div><h2>{editingEntry ? 'Edit abbreviation' : 'Add abbreviation'}</h2><p>Saved directly to the protected Supabase database.</p></div>
              <Button appearance="subtle" icon={<Dismiss20Regular />} onClick={() => setEntryEditorOpen(false)} />
            </div>
            <div className="editor-body">
              <label><span>Full form</span><input value={entryForm.full_form} onChange={(e) => setEntryForm(c => ({...c, full_form: e.target.value}))} placeholder="e.g. Headquarters Company" /></label>
              <label><span>Abbreviation</span><input value={entryForm.abbreviation} onChange={(e) => setEntryForm(c => ({...c, abbreviation: e.target.value}))} placeholder="e.g. HQ Coy" /></label>
              <label>
                <span>Category</span>
                <select value={entryForm.category_id} onChange={(e) => setEntryForm(c => ({...c, category_id: e.target.value}))}>
                  <option value="">Uncategorised</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </label>
              {!editingEntry && entryForm.full_form.trim() && (
                <div className="category-suggestion">
                  <div>
                    <span>Suggested category</span>
                    <b>{categorySuggestion.name}</b>
                    <small>{categorySuggestion.reason} • {categorySuggestion.confidence}% confidence</small>
                  </div>
                  <Button
                    size="small"
                    appearance="secondary"
                    disabled={!categories.some((category) => category.name === categorySuggestion.name)}
                    onClick={() => {
                      const matched = categories.find((category) => category.name === categorySuggestion.name)
                      if (matched) {
                        setEntryForm((current) => ({ ...current, category_id: String(matched.id) }))
                      }
                    }}
                  >
                    Use suggestion
                  </Button>
                </div>
              )}
              <label><span>Aliases</span><input value={entryForm.aliases} onChange={(e) => setEntryForm(c => ({...c, aliases: e.target.value}))} placeholder="Comma separated aliases" /></label>
              <label><span>Notes</span><textarea value={entryForm.notes} onChange={(e) => setEntryForm(c => ({...c, notes: e.target.value}))} placeholder="Optional admin note" /></label>
              <label><span>Priority</span><input type="number" value={entryForm.priority} onChange={(e) => setEntryForm(c => ({...c, priority: e.target.value}))} /></label>
              <label className="status-editor">
                <input type="checkbox" checked={entryForm.active} onChange={(e) => setEntryForm(c => ({...c, active: e.target.checked}))} />
                <span><b>Active</b><small>Visible to normal Mil Abbr users</small></span>
              </label>
            </div>
            <div className="editor-footer">
              <Button appearance="secondary" onClick={() => setEntryEditorOpen(false)}>Cancel</Button>
              <Button appearance="primary" disabled={busy} onClick={() => void saveEntry()}>{editingEntry ? 'Save changes' : 'Add record'}</Button>
            </div>
          </div>
        </div>
      )}

      {categoryEditorOpen && (
        <div className="editor-backdrop">
          <div className="editor-dialog category-editor">
            <div className="editor-head">
              <div><h2>{editingCategory ? 'Edit category' : 'Add category'}</h2><p>Categories are protected by admin-only RLS.</p></div>
              <Button appearance="subtle" icon={<Dismiss20Regular />} onClick={() => setCategoryEditorOpen(false)} />
            </div>
            <div className="editor-body">
              <label><span>Category name</span><input value={categoryForm.name} onChange={(e) => setCategoryForm(c => ({...c, name: e.target.value}))} placeholder="e.g. Formation" /></label>
              <label><span>Description</span><textarea value={categoryForm.description} onChange={(e) => setCategoryForm(c => ({...c, description: e.target.value}))} placeholder="Optional category description" /></label>
              <label><span>Sort order</span><input type="number" value={categoryForm.sort_order} onChange={(e) => setCategoryForm(c => ({...c, sort_order: e.target.value}))} /></label>
              <label className="status-editor">
                <input type="checkbox" checked={categoryForm.active} onChange={(e) => setCategoryForm(c => ({...c, active: e.target.checked}))} />
                <span><b>Active</b><small>Available as a category in Mil Abbr</small></span>
              </label>
            </div>
            <div className="editor-footer">
              <Button appearance="secondary" onClick={() => setCategoryEditorOpen(false)}>Cancel</Button>
              <Button appearance="primary" disabled={busy} onClick={() => void saveCategory()}>{editingCategory ? 'Save category' : 'Add category'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
