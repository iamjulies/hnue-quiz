const DEFAULT_TTL_MS = 120_000;
const STORAGE_PREFIX = 'hnue_swr_v1:';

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

function readPersistedEntry<T>(key: string): CacheEntry<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T> | null;
    if (!parsed || typeof parsed.timestamp !== 'number' || !('data' in parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePersistedEntry<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === 'undefined') return;
  const fullKey = `${STORAGE_PREFIX}${key}`;
  const serialized = JSON.stringify(entry);
  try {
    window.localStorage.setItem(fullKey, serialized);
  } catch {
    // Evict oldest persisted SWR entries if localStorage quota is full, then retry once.
    try {
      const entries: Array<{ k: string; ts: number }> = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
        try {
          const parsed = JSON.parse(window.localStorage.getItem(k) || '') as { timestamp?: number };
          entries.push({ k, ts: typeof parsed?.timestamp === 'number' ? parsed.timestamp : 0 });
        } catch {
          entries.push({ k, ts: 0 });
        }
      }
      entries.sort((a, b) => a.ts - b.ts);
      const removeCount = Math.max(1, Math.ceil(entries.length / 2));
      for (let i = 0; i < removeCount && i < entries.length; i++) {
        window.localStorage.removeItem(entries[i].k);
      }
      window.localStorage.setItem(fullKey, serialized);
    } catch {
      // Ignore if storage is unavailable (e.g. private browsing restrictions).
    }
  }
}

function removePersistedByPrefix(prefix?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      const cacheKey = k.slice(STORAGE_PREFIX.length);
      if (!prefix || cacheKey.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors.
  }
}

/**
 * Read a cached entry without evicting stale data.
 * Hydrates from localStorage when `persist` is enabled and memory misses.
 * Returns null if the key has never been cached or was invalidated.
 */
export function getCached<T>(
  key: string,
  ttlMs = DEFAULT_TTL_MS,
  options?: { persist?: boolean },
): CacheReadResult<T> | null {
  let entry = store.get(key) as CacheEntry<T> | undefined;
  if (!entry && options?.persist) {
    const persisted = readPersistedEntry<T>(key);
    if (persisted) {
      store.set(key, persisted);
      entry = persisted;
    }
  }
  if (!entry) return null;
  return {
    data: entry.data,
    isStale: Date.now() - entry.timestamp > ttlMs,
  };
}

/** Write or refresh an entry in the in-memory cache (and optionally localStorage). */
export function setCached<T>(
  key: string,
  data: T,
  options?: { persist?: boolean },
): T {
  const entry: CacheEntry<T> = {
    data,
    timestamp: Date.now(),
  };
  store.set(key, entry);
  if (options?.persist) {
    writePersistedEntry(key, entry);
  }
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
    removePersistedByPrefix();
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
  removePersistedByPrefix(prefix);
}

/**
 * Fetch and cache data with concurrent request deduplication.
 * Reuses fresh cache unless `force` is true.
 */
export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: { ttlMs?: number; force?: boolean; persist?: boolean },
): Promise<T> {
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const cached = getCached<T>(key, ttlMs, { persist: options?.persist });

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
        setCached(key, result, { persist: options?.persist });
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
    persist?: boolean;
    isActive?: () => boolean;
    onLoading?: (loading: boolean) => void;
  },
): Promise<T | null> {
  const isActive = options?.isActive ?? (() => true);
  const cached = getCached<T>(key, options?.ttlMs, { persist: options?.persist });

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
        persist: options?.persist,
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
      persist: options?.persist,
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
