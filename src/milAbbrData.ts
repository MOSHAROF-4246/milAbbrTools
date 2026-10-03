import { supabase } from './supabase'

export type MilAbbrEntry = {
  id: number
  abbr: string
  full: string
  category: string
  aliases: string[]
  searchTerms: string[]
  priority: number
}

export type DataSource = 'cloud' | 'cache' | 'builtin'

export type MilAbbrSnapshot = {
  version: string
  updatedAt: string
  categories: string[]
  entries: MilAbbrEntry[]
  source: DataSource
}

export type MilAbbrCacheMeta = {
  cachedAt: string | null
  lastCheckedAt: string | null
}

export type PublishedReleaseInfo = {
  version: string
  updatedAt: string
}

const DB_NAME = 'milabbr-client-cache'
const DB_VERSION = 1
const STORE_NAME = 'snapshots'
const SNAPSHOT_KEY = 'current'
const META_KEY = 'meta'
const CACHE_SCHEMA = 2

type CacheEnvelope = {
  schema: number
  snapshot: MilAbbrSnapshot
  cachedAt: string
}

const builtinSnapshot: MilAbbrSnapshot = {
  version: 'builtin-1.0.0',
  updatedAt: new Date(0).toISOString(),
  source: 'builtin',
  categories: [
    'Formation',
    'Appointment',
    'Operations',
    'Signals',
    'General',
    'Command & Staff',
  ],
  entries: [
    {
      id: -1,
      abbr: 'HQ',
      full: 'Headquarters',
      category: 'Command & Staff',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -2,
      abbr: 'HQ Coy',
      full: 'Headquarters Company',
      category: 'Formation',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -3,
      abbr: 'Coy',
      full: 'Company',
      category: 'Formation',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -4,
      abbr: 'Bn',
      full: 'Battalion',
      category: 'Formation',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -5,
      abbr: 'Comd',
      full: 'Commander',
      category: 'Appointment',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -6,
      abbr: 'Sig Pl',
      full: 'Signal Platoon',
      category: 'Signals',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
    {
      id: -7,
      abbr: 'CO',
      full: 'Commanding Officer',
      category: 'Appointment',
      aliases: [],
      searchTerms: [],
      priority: 0,
    },
  ],
}

function openCache(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is unavailable.'))
      return
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(request.error ?? new Error('Unable to open local database.'))
  })
}

function cloneSnapshot(
  snapshot: MilAbbrSnapshot,
  source: DataSource,
): MilAbbrSnapshot {
  return {
    ...snapshot,
    source,
    categories: [...snapshot.categories],
    entries: snapshot.entries.map((entry) => ({
      ...entry,
      aliases: [...entry.aliases],
      searchTerms: [...entry.searchTerms],
    })),
  }
}

function isValidSnapshot(value: unknown): value is MilAbbrSnapshot {
  if (!value || typeof value !== 'object') return false

  const snapshot = value as Partial<MilAbbrSnapshot>

  if (
    typeof snapshot.version !== 'string' ||
    !snapshot.version.trim() ||
    typeof snapshot.updatedAt !== 'string' ||
    !Array.isArray(snapshot.entries) ||
    snapshot.entries.length === 0 ||
    !Array.isArray(snapshot.categories)
  ) {
    return false
  }

  return snapshot.entries.every((entry) => {
    if (!entry || typeof entry !== 'object') return false

    const candidate = entry as Partial<MilAbbrEntry>

    return (
      typeof candidate.id === 'number' &&
      typeof candidate.abbr === 'string' &&
      candidate.abbr.trim().length > 0 &&
      typeof candidate.full === 'string' &&
      candidate.full.trim().length > 0 &&
      typeof candidate.category === 'string' &&
      Array.isArray(candidate.aliases) &&
      Array.isArray(candidate.searchTerms) &&
      typeof candidate.priority === 'number'
    )
  })
}

function normalizeCachedSnapshot(
  value: unknown,
): {
  snapshot: MilAbbrSnapshot
  cachedAt: string | null
} | null {
  // Step 24 envelope.
  if (
    value &&
    typeof value === 'object' &&
    'snapshot' in value
  ) {
    const envelope = value as Partial<CacheEnvelope>

    if (isValidSnapshot(envelope.snapshot)) {
      return {
        snapshot: cloneSnapshot(
          envelope.snapshot,
          'cache',
        ),
        cachedAt:
          typeof envelope.cachedAt === 'string'
            ? envelope.cachedAt
            : null,
      }
    }
  }

  // Backward compatibility with the old Step 10/17 direct-snapshot cache.
  if (isValidSnapshot(value)) {
    return {
      snapshot: cloneSnapshot(value, 'cache'),
      cachedAt: null,
    }
  }

  return null
}

async function readStoreValue<T>(
  key: string,
): Promise<T | null> {
  if (!('indexedDB' in window)) return null

  try {
    const db = await openCache()

    return await new Promise<T | null>(
      (resolve, reject) => {
        const tx = db.transaction(
          STORE_NAME,
          'readonly',
        )
        const store = tx.objectStore(STORE_NAME)
        const request = store.get(key)

        request.onsuccess = () =>
          resolve(
            request.result === undefined
              ? null
              : (request.result as T),
          )

        request.onerror = () =>
          reject(
            request.error ??
              new Error('Unable to read local database.'),
          )

        tx.oncomplete = () => db.close()
        tx.onerror = () => db.close()
      },
    )
  } catch {
    return null
  }
}

async function writeStoreValue(
  key: string,
  value: unknown,
) {
  if (!('indexedDB' in window)) return

  try {
    const db = await openCache()

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        STORE_NAME,
        'readwrite',
      )
      const store = tx.objectStore(STORE_NAME)

      store.put(value, key)

      tx.oncomplete = () => {
        db.close()
        resolve()
      }

      tx.onerror = () => {
        db.close()
        reject(
          tx.error ??
            new Error('Unable to write local database.'),
        )
      }
    })
  } catch {
    // Local cache failure must never prevent the add-in from running.
  }
}

export async function readCachedSnapshot():
  Promise<MilAbbrSnapshot | null> {
  const value = await readStoreValue<unknown>(
    SNAPSHOT_KEY,
  )
  const normalized = normalizeCachedSnapshot(value)

  return normalized?.snapshot ?? null
}

export async function readCacheMeta():
  Promise<MilAbbrCacheMeta> {
  const snapshotValue = await readStoreValue<unknown>(
    SNAPSHOT_KEY,
  )
  const normalized =
    normalizeCachedSnapshot(snapshotValue)

  const storedMeta =
    await readStoreValue<Partial<MilAbbrCacheMeta>>(
      META_KEY,
    )

  return {
    cachedAt:
      typeof storedMeta?.cachedAt === 'string'
        ? storedMeta.cachedAt
        : normalized?.cachedAt ?? null,
    lastCheckedAt:
      typeof storedMeta?.lastCheckedAt === 'string'
        ? storedMeta.lastCheckedAt
        : null,
  }
}

export async function writeCachedSnapshot(
  snapshot: MilAbbrSnapshot,
  checkedAt = new Date().toISOString(),
) {
  const cachedAt = new Date().toISOString()

  const envelope: CacheEnvelope = {
    schema: CACHE_SCHEMA,
    cachedAt,
    snapshot: cloneSnapshot(
      snapshot,
      'cache',
    ),
  }

  await writeStoreValue(
    SNAPSHOT_KEY,
    envelope,
  )

  await writeStoreValue(META_KEY, {
    cachedAt,
    lastCheckedAt: checkedAt,
  } satisfies MilAbbrCacheMeta)
}

export async function markDatabaseChecked(
  checkedAt = new Date().toISOString(),
) {
  const meta = await readCacheMeta()

  await writeStoreValue(META_KEY, {
    ...meta,
    lastCheckedAt: checkedAt,
  } satisfies MilAbbrCacheMeta)
}

export function getBuiltinSnapshot():
  MilAbbrSnapshot {
  return cloneSnapshot(
    builtinSnapshot,
    'builtin',
  )
}

function isSupabaseConfigured() {
  return Boolean(supabase)
}

async function fetchAllActiveAbbreviations() {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const pageSize = 1000
  const allRows: any[] = []

  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1

    const { data, error } = await supabase
      .from('abbreviations')
      .select(`
        id,
        abbreviation,
        full_form,
        aliases,
        search_terms,
        priority,
        category:categories(name)
      `)
      .eq('active', true)
      .order('priority', {
        ascending: false,
      })
      .order('full_form', {
        ascending: true,
      })
      .order('id', {
        ascending: true,
      })
      .range(from, to)

    if (error) throw error

    const rows = data ?? []
    allRows.push(...rows)

    if (rows.length < pageSize) break
  }

  return allRows
}

/**
 * Very small network request.
 *
 * Step 24 checks the latest published release FIRST. The full 2,000+ row
 * dictionary is downloaded only when the release version changes.
 */
export async function fetchPublishedReleaseInfo():
  Promise<PublishedReleaseInfo> {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const { data, error } = await supabase
    .from('database_releases')
    .select(
      'version,published_at,created_at',
    )
    .eq('published', true)
    .order('published_at', {
      ascending: false,
    })
    .limit(1)
    .maybeSingle()

  if (error) throw error

  if (!data?.version) {
    return {
      version: 'live',
      updatedAt: new Date().toISOString(),
    }
  }

  return {
    version: String(data.version),
    updatedAt: String(
      data.published_at ??
        data.created_at ??
        new Date().toISOString(),
    ),
  }
}

export async function fetchCloudSnapshot(
  releaseInfo?: PublishedReleaseInfo,
): Promise<MilAbbrSnapshot> {
  if (!supabase) {
    throw new Error('Supabase is not configured.')
  }

  const release =
    releaseInfo ??
    (await fetchPublishedReleaseInfo())

  const [
    abbrRows,
    categoryResponse,
  ] = await Promise.all([
    fetchAllActiveAbbreviations(),

    supabase
      .from('categories')
      .select('name,sort_order')
      .eq('active', true)
      .order('sort_order', {
        ascending: true,
      })
      .order('name', {
        ascending: true,
      }),
  ])

  if (categoryResponse.error) {
    throw categoryResponse.error
  }

  const entries: MilAbbrEntry[] =
    abbrRows.map((row: any) => ({
      id: Number(row.id),
      abbr: String(
        row.abbreviation ?? '',
      ),
      full: String(
        row.full_form ?? '',
      ),
      category: String(
        row.category?.name ??
          'Uncategorised',
      ),
      aliases: Array.isArray(row.aliases)
        ? row.aliases.map(String)
        : [],
      searchTerms: Array.isArray(
        row.search_terms,
      )
        ? row.search_terms.map(String)
        : [],
      priority:
        Number(row.priority) || 0,
    }))

  const categories =
    (categoryResponse.data ?? [])
      .map((row: any) =>
        String(row.name ?? '').trim(),
      )
      .filter(Boolean)

  const snapshot: MilAbbrSnapshot = {
    version: release.version,
    updatedAt: release.updatedAt,
    categories,
    entries,
    source: 'cloud',
  }

  if (!isValidSnapshot(snapshot)) {
    throw new Error(
      'The downloaded Mil Abbr database is invalid or empty.',
    )
  }

  return snapshot
}

export function canUseCloudDatabase() {
  return isSupabaseConfigured()
}
