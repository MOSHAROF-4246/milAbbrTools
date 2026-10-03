import React from 'react'
import {
  canUseCloudDatabase,
  fetchCloudSnapshot,
  fetchPublishedReleaseInfo,
  getBuiltinSnapshot,
  markDatabaseChecked,
  readCachedSnapshot,
  readCacheMeta,
  writeCachedSnapshot,
  type MilAbbrSnapshot,
} from './milAbbrData'

const AUTO_CHECK_INTERVAL_MS =
  6 * 60 * 60 * 1000

function browserOnline() {
  if (typeof navigator === 'undefined') {
    return true
  }

  return navigator.onLine !== false
}

function isRecentCheck(value: string | null) {
  if (!value) return false

  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) {
    return false
  }

  return (
    Date.now() - timestamp <
    AUTO_CHECK_INTERVAL_MS
  )
}

export function useMilAbbrData() {
  const [snapshot, setSnapshot] =
    React.useState<MilAbbrSnapshot>(
      getBuiltinSnapshot(),
    )
  const snapshotRef =
    React.useRef(snapshot)

  const [syncing, setSyncing] =
    React.useState(false)
  const [syncError, setSyncError] =
    React.useState<string | null>(null)
  const [online, setOnline] =
    React.useState(browserOnline)
  const [lastCheckedAt, setLastCheckedAt] =
    React.useState<string | null>(null)
  const [cacheReady, setCacheReady] =
    React.useState(false)

  React.useEffect(() => {
    snapshotRef.current = snapshot
  }, [snapshot])

  const useSnapshot = React.useCallback(
    (next: MilAbbrSnapshot) => {
      snapshotRef.current = next
      setSnapshot(next)
      return next
    },
    [],
  )

  /**
   * Offline-first database refresh.
   *
   * Network flow:
   *
   *   release metadata (tiny request)
   *          ↓
   *   same version? ── yes ──> keep local cache
   *          ↓ no
   *   download full dictionary once
   *          ↓
   *   replace local IndexedDB cache
   *
   * `forceDownload` is deliberately separate from a normal manual check.
   * "Check database" therefore does not waste bandwidth if the release has
   * not changed.
   */
  const refresh = React.useCallback(
    async (
      options: {
        forceDownload?: boolean
        quietOffline?: boolean
      } = {},
    ) => {
      const current = snapshotRef.current

      if (!canUseCloudDatabase()) {
        const cached =
          await readCachedSnapshot()

        if (cached) {
          setSyncError(
            'Cloud database is not configured. Using offline cache.',
          )
          return useSnapshot(cached)
        }

        const builtin =
          getBuiltinSnapshot()

        setSyncError(
          'Cloud database is not configured. Using built-in fallback.',
        )

        return useSnapshot(builtin)
      }

      if (!browserOnline()) {
        setOnline(false)

        if (!options.quietOffline) {
          setSyncError(
            'Offline. Mil Abbr is using the local database.',
          )
        }

        const cached =
          current.source === 'cache'
            ? current
            : await readCachedSnapshot()

        if (cached) {
          return useSnapshot({
            ...cached,
            source: 'cache',
          })
        }

        return useSnapshot(
          getBuiltinSnapshot(),
        )
      }

      setOnline(true)
      setSyncing(true)
      setSyncError(null)

      try {
        // Tiny metadata-only request first.
        const release =
          await fetchPublishedReleaseInfo()

        const checkedAt =
          new Date().toISOString()

        setLastCheckedAt(checkedAt)
        await markDatabaseChecked(
          checkedAt,
        )

        const local =
          current.source !== 'builtin'
            ? current
            : await readCachedSnapshot()

        const sameRelease =
          local &&
          local.entries.length > 0 &&
          local.version === release.version

        if (
          sameRelease &&
          !options.forceDownload
        ) {
          // Keep the locally cached bytes; do not redownload 2,000+ records.
          return useSnapshot({
            ...local,
            source: 'cache',
          })
        }

        const cloud =
          await fetchCloudSnapshot(
            release,
          )

        useSnapshot(cloud)

        // The downloaded version becomes the permanent offline copy.
        await writeCachedSnapshot(
          cloud,
          checkedAt,
        )

        return cloud
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to check the cloud database.'

        setSyncError(message)

        const cached =
          await readCachedSnapshot()

        if (cached) {
          return useSnapshot(cached)
        }

        return useSnapshot(
          getBuiltinSnapshot(),
        )
      } finally {
        setSyncing(false)
      }
    },
    [useSnapshot],
  )

  React.useEffect(() => {
    let alive = true

    const initialize = async () => {
      /**
       * 1. Load IndexedDB first.
       *
       * No network wait is required before Mil Abbr can search/convert.
       */
      const [cached, meta] =
        await Promise.all([
          readCachedSnapshot(),
          readCacheMeta(),
        ])

      if (!alive) return

      setLastCheckedAt(
        meta.lastCheckedAt,
      )

      if (cached) {
        useSnapshot(cached)
      }

      setCacheReady(true)

      /**
       * 2. Background release check only when useful.
       *
       * If we checked recently, opening Word/PowerPoint again does not create
       * another cloud request.
       */
      if (
        browserOnline() &&
        canUseCloudDatabase() &&
        !isRecentCheck(
          meta.lastCheckedAt,
        )
      ) {
        await refresh({
          quietOffline: true,
        })
      }
    }

    void initialize()

    const handleOnline = () => {
      if (!alive) return

      setOnline(true)

      // When connectivity returns, check metadata in the background.
      void refresh({
        quietOffline: true,
      })
    }

    const handleOffline = () => {
      if (!alive) return
      setOnline(false)
    }

    window.addEventListener(
      'online',
      handleOnline,
    )
    window.addEventListener(
      'offline',
      handleOffline,
    )

    return () => {
      alive = false

      window.removeEventListener(
        'online',
        handleOnline,
      )
      window.removeEventListener(
        'offline',
        handleOffline,
      )
    }
  }, [refresh, useSnapshot])

  return {
    snapshot,
    syncing,
    syncError,
    refresh,
    online,
    lastCheckedAt,
    cacheReady,
  }
}
