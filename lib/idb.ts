const DB_NAME = 'tankerproof'
const DB_VERSION = 1

export type IdbStore = 'photos' | 'queue'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this browser.'))
  }
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos')
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      dbPromise = null
      reject(request.error ?? new Error('Could not open the offline store.'))
    }
  })
  return dbPromise
}

async function run<T>(
  store: IdbStore,
  mode: IDBTransactionMode,
  operation: (objectStore: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb()
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const request = operation(tx.objectStore(store))
    tx.oncomplete = () => resolve(request ? request.result : undefined)
    tx.onerror = () => reject(tx.error ?? new Error('The offline store rejected the write.'))
    tx.onabort = () => reject(tx.error ?? new Error('The offline store aborted the write.'))
  })
}

export async function idbGet<T>(store: IdbStore, key: string): Promise<T | null> {
  const value = await run<T>(store, 'readonly', (s) => s.get(key))
  return value ?? null
}

export async function idbGetAll<T>(store: IdbStore): Promise<T[]> {
  const values = await run<T[]>(store, 'readonly', (s) => s.getAll())
  return values ?? []
}

export async function idbPut(store: IdbStore, key: string, value: unknown): Promise<void> {
  await run(store, 'readwrite', (s) => {
    s.put(value, key)
  })
}

export async function idbDelete(store: IdbStore, key: string): Promise<void> {
  await run(store, 'readwrite', (s) => {
    s.delete(key)
  })
}

export async function putPhoto(key: string, blob: Blob): Promise<void> {
  await idbPut('photos', key, blob)
}

export async function getPhotoBlob(key: string): Promise<Blob | null> {
  return idbGet<Blob>('photos', key)
}
