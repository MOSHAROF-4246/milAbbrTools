import { supabase } from './supabase'

export type CategoryRow = {
  id: number
  name: string
  description: string | null
  active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export type AbbreviationSort =
  | 'full-asc'
  | 'full-desc'
  | 'abbr-asc'
  | 'abbr-desc'
  | 'updated-desc'
  | 'updated-asc'

export type AbbreviationRow = {
  id: number
  abbreviation: string
  full_form: string
  category_id: number | null
  aliases: string[]
  search_terms: string[]
  notes: string | null
  priority: number
  active: boolean
  category_source: 'manual' | 'auto'
  category_confidence: number | null
  reviewed_at: string | null
  reviewed_by: string | null
  created_at: string
  updated_at: string
  category: CategoryRow | null
}

export type ReleaseRow = {
  id: number
  version: string
  notes: string | null
  record_count: number
  published: boolean
  published_at: string | null
  created_at: string
  snapshot_available: boolean
}

export type ReleaseSnapshot = {
  format_version: 1
  version: string
  exported_at: string
  categories: Array<{
    name: string
    description: string | null
    sort_order: number
    active: boolean
  }>
  records: Array<{
    abbreviation: string
    full_form: string
    category: string | null
    category_source: 'manual' | 'auto'
    category_confidence: number | null
    aliases: string[]
    search_terms: string[]
    notes: string | null
    priority: number
    active: boolean
  }>
}

export type AutoCategorySummary = {
  processed: number
  auto_categorized: number
  review_required: number
  manual_preserved: number
}

export type AutoCategoryPreview = {
  eligible: number
  manual_preserved: number
  review_required: number
  low_confidence: number
  distribution: Record<string, number>
}

export type MappingValidationRow = {
  id: number
  validation_type: 'full_variants' | 'abbreviation_multi_mapping'
  group_key: string
  group_signature: string
  record_ids: number[]
  note: string | null
  validated_by: string | null
  validated_at: string
  updated_at: string
}

function db() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export async function getCurrentUserId() {
  const { data, error } = await db().auth.getUser()
  if (error) throw error
  if (!data.user) throw new Error('No authenticated admin session.')
  return data.user.id
}

export async function fetchCategories(): Promise<CategoryRow[]> {
  const { data, error } = await db()
    .from('categories')
    .select('id,name,description,active,sort_order,created_at,updated_at')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) throw error
  return (data ?? []) as CategoryRow[]
}

function getSortConfig(sort: AbbreviationSort) {
  switch (sort) {
    case 'full-desc':
      return { column: 'full_form', ascending: false }
    case 'abbr-asc':
      return { column: 'abbreviation', ascending: true }
    case 'abbr-desc':
      return { column: 'abbreviation', ascending: false }
    case 'updated-desc':
      return { column: 'updated_at', ascending: false }
    case 'updated-asc':
      return { column: 'updated_at', ascending: true }
    case 'full-asc':
    default:
      return { column: 'full_form', ascending: true }
  }
}

export async function fetchAbbreviations(
  sort: AbbreviationSort = 'full-asc',
): Promise<AbbreviationRow[]> {
  const pageSize = 1000
  const allRows: AbbreviationRow[] = []
  const sortConfig = getSortConfig(sort)

  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1

    const { data, error } = await db()
      .from('abbreviations')
      .select(`
        id,
        abbreviation,
        full_form,
        category_id,
        aliases,
        search_terms,
        notes,
        priority,
        active,
        category_source,
        category_confidence,
        reviewed_at,
        reviewed_by,
        created_at,
        updated_at,
        category:categories (
          id,
          name,
          description,
          active,
          sort_order,
          created_at,
          updated_at
        )
      `)
      .order(sortConfig.column, { ascending: sortConfig.ascending })
      .order('id', { ascending: sortConfig.ascending })
      .range(from, to)

    if (error) throw error

    const rows = (data ?? []) as unknown as AbbreviationRow[]
    allRows.push(...rows)

    if (rows.length < pageSize) break
  }

  return allRows
}

export async function fetchMappingValidations(): Promise<MappingValidationRow[]> {
  const { data, error } = await db()
    .from('mapping_validations')
    .select('id,validation_type,group_key,group_signature,record_ids,note,validated_by,validated_at,updated_at')
    .order('validated_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as MappingValidationRow[]
}

export async function upsertMappingValidation(input: {
  validation_type: MappingValidationRow['validation_type']
  group_key: string
  group_signature: string
  record_ids: number[]
  note?: string | null
}) {
  const userId = await getCurrentUserId()
  const now = new Date().toISOString()

  const { error } = await db()
    .from('mapping_validations')
    .upsert({
      validation_type: input.validation_type,
      group_key: input.group_key,
      group_signature: input.group_signature,
      record_ids: [...new Set(input.record_ids)].sort((a, b) => a - b),
      note: input.note ?? null,
      validated_by: userId,
      validated_at: now,
      updated_at: now,
    }, {
      onConflict: 'validation_type,group_key',
    })

  if (error) throw error
}

export async function deleteMappingValidation(
  validationType: MappingValidationRow['validation_type'],
  groupKey: string,
) {
  const { error } = await db()
    .from('mapping_validations')
    .delete()
    .eq('validation_type', validationType)
    .eq('group_key', groupKey)

  if (error) throw error
}

export async function fetchReleases(): Promise<ReleaseRow[]> {
  const { data, error } = await db()
    .from('database_releases')
    .select('id,version,notes,record_count,published,published_at,created_at,snapshot_available')
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as ReleaseRow[]
}

export async function fetchReleaseSnapshot(id: number): Promise<ReleaseSnapshot> {
  const { data, error } = await db()
    .from('database_releases')
    .select('snapshot,snapshot_available')
    .eq('id', id)
    .single()

  if (error) throw error
  if (!data?.snapshot_available || !data.snapshot) {
    throw new Error('This legacy release has no archived snapshot.')
  }
  return data.snapshot as ReleaseSnapshot
}

export async function createAbbreviation(input: {
  abbreviation: string
  full_form: string
  category_id: number | null
  aliases?: string[]
  notes?: string | null
  priority?: number
  active: boolean
}) {
  const userId = await getCurrentUserId()
  const { error } = await db().from('abbreviations').insert({
    ...input,
    aliases: input.aliases ?? [],
    notes: input.notes || null,
    priority: input.priority ?? 0,
    category_source: 'manual',
    category_confidence: null,
    reviewed_at: new Date().toISOString(),
    reviewed_by: userId,
    created_by: userId,
    updated_by: userId,
  })
  if (error) throw error
}

export async function updateAbbreviation(
  id: number,
  input: {
    abbreviation: string
    full_form: string
    category_id: number | null
    aliases?: string[]
    notes?: string | null
    priority?: number
    active: boolean
  },
) {
  const userId = await getCurrentUserId()
  const { error } = await db()
    .from('abbreviations')
    .update({
      ...input,
      aliases: input.aliases ?? [],
      notes: input.notes || null,
      priority: input.priority ?? 0,
      category_source: 'manual',
      category_confidence: null,
      reviewed_at: new Date().toISOString(),
      reviewed_by: userId,
      updated_by: userId,
    })
    .eq('id', id)
  if (error) throw error
}

const BULK_BATCH_SIZE = 200

function splitIds(ids: number[]) {
  const unique = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))]
  const batches: number[][] = []
  for (let offset = 0; offset < unique.length; offset += BULK_BATCH_SIZE) {
    batches.push(unique.slice(offset, offset + BULK_BATCH_SIZE))
  }
  return batches
}

export async function markAbbreviationsReviewed(ids: number[]) {
  if (!ids.length) return

  const userId = await getCurrentUserId()
  const reviewedAt = new Date().toISOString()

  for (const batch of splitIds(ids)) {
    const { error } = await db()
      .from('abbreviations')
      .update({
        category_source: 'manual',
        category_confidence: null,
        reviewed_at: reviewedAt,
        reviewed_by: userId,
        updated_by: userId,
      })
      .in('id', batch)

    if (error) throw error
  }
}

export async function bulkAssignAbbreviationCategory(
  ids: number[],
  categoryId: number | null,
) {
  if (!ids.length) return

  const userId = await getCurrentUserId()
  const reviewedAt = new Date().toISOString()

  for (const batch of splitIds(ids)) {
    const { error } = await db()
      .from('abbreviations')
      .update({
        category_id: categoryId,
        category_source: 'manual',
        category_confidence: null,
        reviewed_at: reviewedAt,
        reviewed_by: userId,
        updated_by: userId,
      })
      .in('id', batch)

    if (error) throw error
  }
}

export async function bulkSetAbbreviationActive(ids: number[], active: boolean) {
  if (!ids.length) return

  const userId = await getCurrentUserId()

  for (const batch of splitIds(ids)) {
    const { error } = await db()
      .from('abbreviations')
      .update({
        active,
        updated_by: userId,
      })
      .in('id', batch)

    if (error) throw error
  }
}

export async function deleteAbbreviation(id: number) {
  const { error } = await db().from('abbreviations').delete().eq('id', id)
  if (error) throw error
}

export async function createCategory(input: {
  name: string
  description?: string | null
  active: boolean
  sort_order: number
}) {
  const { error } = await db().from('categories').insert({
    name: input.name,
    description: input.description || null,
    active: input.active,
    sort_order: input.sort_order,
  })
  if (error) throw error
}

export async function updateCategory(
  id: number,
  input: {
    name: string
    description?: string | null
    active: boolean
    sort_order: number
  },
) {
  const { error } = await db()
    .from('categories')
    .update({
      name: input.name,
      description: input.description || null,
      active: input.active,
      sort_order: input.sort_order,
    })
    .eq('id', id)
  if (error) throw error
}

export async function deleteCategory(id: number) {
  const { error } = await db().from('categories').delete().eq('id', id)
  if (error) throw error
}

export function buildReleaseSnapshot(
  version: string,
  entries: AbbreviationRow[],
  categories: CategoryRow[],
): ReleaseSnapshot {
  return {
    format_version: 1,
    version,
    exported_at: new Date().toISOString(),
    categories: categories.map((category) => ({
      name: category.name,
      description: category.description,
      sort_order: category.sort_order,
      active: category.active,
    })),
    records: entries.map((entry) => ({
      abbreviation: entry.abbreviation,
      full_form: entry.full_form,
      category: entry.category?.name ?? null,
      category_source: entry.category_source ?? 'manual',
      category_confidence: entry.category_confidence ?? null,
      aliases: entry.aliases ?? [],
      search_terms: entry.search_terms ?? [],
      notes: entry.notes,
      priority: entry.priority,
      active: entry.active,
    })),
  }
}

export async function publishRelease(input: {
  version: string
  notes: string
  record_count: number
  snapshot: ReleaseSnapshot
}) {
  const userId = await getCurrentUserId()
  const { error } = await db().from('database_releases').insert({
    version: input.version,
    notes: input.notes || null,
    record_count: input.record_count,
    published: true,
    published_at: new Date().toISOString(),
    published_by: userId,
    snapshot: input.snapshot,
    snapshot_available: true,
  })
  if (error) throw error
}


export async function previewAutoCategorize(): Promise<AutoCategoryPreview> {
  const { data, error } = await db().rpc('preview_auto_categorize_milabbr_all')
  if (error) throw error

  const result = (data ?? {}) as Partial<AutoCategoryPreview>
  return {
    eligible: Number(result.eligible) || 0,
    manual_preserved: Number(result.manual_preserved) || 0,
    review_required: Number(result.review_required) || 0,
    low_confidence: Number(result.low_confidence) || 0,
    distribution:
      result.distribution && typeof result.distribution === 'object'
        ? (result.distribution as Record<string, number>)
        : {},
  }
}

export async function autoCategorizeAbbreviations(): Promise<AutoCategorySummary> {
  const { data, error } = await db().rpc('auto_categorize_milabbr_all')
  if (error) throw error

  const result = (data ?? {}) as Partial<AutoCategorySummary>
  return {
    processed: Number(result.processed) || 0,
    auto_categorized: Number(result.auto_categorized) || 0,
    review_required: Number(result.review_required) || 0,
    manual_preserved: Number(result.manual_preserved) || 0,
  }
}

export type ImportRecord = {
  abbreviation: string
  full_form: string
  category?: string | null
  aliases?: string[]
  search_terms?: string[]
  terms?: string[]
  notes?: string | null
  priority?: number
  active?: boolean
}

export type ImportSummary = {
  inserted: number
  updated: number
  skipped: number
  total: number
}

export async function importAbbreviationRecords(
  records: ImportRecord[],
): Promise<ImportSummary> {
  const valid = records
    .map((record) => ({
      abbreviation: record.abbreviation?.trim(),
      full_form: record.full_form?.trim(),
      category: record.category?.trim() || null,
      aliases: Array.isArray(record.aliases) ? record.aliases : [],
      search_terms: Array.isArray(record.search_terms)
        ? record.search_terms
        : Array.isArray(record.terms)
          ? record.terms
          : [],
      notes: record.notes?.trim() || null,
      priority: Number(record.priority) || 0,
      active: record.active !== false,
    }))
    .filter((record) => record.abbreviation && record.full_form)

  if (!valid.length) {
    throw new Error('No valid records found in the import file.')
  }

  const batchSize = 250
  let inserted = 0
  let updated = 0
  let skipped = 0

  for (let offset = 0; offset < valid.length; offset += batchSize) {
    const batch = valid.slice(offset, offset + batchSize)

    const { data, error } = await db().rpc('import_milabbr_batch', {
      records: batch,
    })

    if (error) throw error

    const result = (data ?? {}) as {
      inserted?: number
      updated?: number
      skipped?: number
    }

    inserted += Number(result.inserted) || 0
    updated += Number(result.updated) || 0
    skipped += Number(result.skipped) || 0
  }

  return {
    inserted,
    updated,
    skipped,
    total: valid.length,
  }
}
