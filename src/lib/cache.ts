const DEFAULT_TTL_MS = 120_000;

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

export interface CacheReadResult<T> {
  data: T;
  isStale: boolean;
}

const store = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const generations = new Map<string, number>();

function getGeneration(key: string): number {
  return generations.get(key) ?? 0;
}

function bumpGeneration(key: string): void {
  generations.set(key, getGeneration(key) + 1);
}

/**
 * Read a cached entry without evicting stale data.
 * Returns null if the key has never been cached or was invalidated.
 */
export function getCached<T>(key: string, ttlMs = DEFAULT_TTL_MS): CacheReadResult<T> | null {
  const entry = store.get(key);
  if (!entry) return null;
  return {
    data: entry.data as T,
    isStale: Date.now() - entry.timestamp > ttlMs,
  };
}

/** Write or refresh an entry in the in-memory cache. */
export function setCached<T>(key: string, data: T): T {
  store.set(key, {
    data,
    timestamp: Date.now(),
  });
  return data;
}

/**
 * Invalidate all cache entries matching `prefix` (or clear the entire cache if omitted).
 * Bumps generation counters so any older in-flight fetch will not overwrite fresh state.
 */
export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    for (const key of store.keys()) bumpGeneration(key);
    for (const key of inFlight.keys()) bumpGeneration(key);
    store.clear();
    inFlight.clear();
    return;
  }

  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      bumpGeneration(key);
      store.delete(key);
    }
  }
  for (const key of inFlight.keys()) {
    if (key.startsWith(prefix)) {
      bumpGeneration(key);
      inFlight.delete(key);
    }
  }
}

/**
 * Fetch and cache data with concurrent request deduplication.
 * Reuses fresh cache unless `force` is true.
 */
export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: { ttlMs?: number; force?: boolean },
): Promise<T> {
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const cached = getCached<T>(key, ttlMs);

  if (cached && !cached.isStale && !options?.force) {
    return cached.data;
  }

  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) {
    return pending;
  }

  const gen = getGeneration(key);
  const promise = fetcher()
    .then((result) => {
      if (getGeneration(key) === gen) {
        setCached(key, result);
      }
      return result;
    })
    .finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, promise);
  return promise;
}

/**
 * Stale-While-Revalidate helper:
 * - If cached data exists (fresh or stale), immediately passes it to `onData` without turning loading on.
 * - If cached data is stale (past TTL), silently revalidates in the background and calls `onData` again.
 * - Only triggers `onLoading(true)` on a cold cache miss.
 */
export async function loadSWR<T>(
  key: string,
  fetcher: () => Promise<T>,
  onData: (data: T) => void,
  options?: {
    ttlMs?: number;
    isActive?: () => boolean;
    onLoading?: (loading: boolean) => void;
  },
): Promise<T | null> {
  const isActive = options?.isActive ?? (() => true);
  const cached = getCached<T>(key, options?.ttlMs);

  if (cached) {
    if (isActive()) {
      onData(cached.data);
      options?.onLoading?.(false);
    }
    if (!cached.isStale) {
      return cached.data;
    }
    try {
      const fresh = await fetchWithCache(key, fetcher, {
        ttlMs: options?.ttlMs,
        force: true,
      });
      if (isActive()) {
        onData(fresh);
      }
      return fresh;
    } catch {
      return cached.data;
    }
  }

  options?.onLoading?.(true);
  try {
    const fresh = await fetchWithCache(key, fetcher, {
      ttlMs: options?.ttlMs,
    });
    if (isActive()) {
      onData(fresh);
    }
    return fresh;
  } finally {
    if (isActive()) {
      options?.onLoading?.(false);
    }
  }
}
