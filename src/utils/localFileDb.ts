import { DocumentItem } from '../types';

const DB_NAME = 'sn_cad_reader_pro_db';
const DB_VERSION = 1;
const STORE_NAME = 'user_files';

interface StoredFileRecord {
  id: string;
  meta: Omit<DocumentItem, 'dataUrl'>;
  blob?: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveUserFileToDb(doc: DocumentItem, blob?: Blob): Promise<void> {
  try {
    const db = await openDb();
    const { dataUrl: _omit, ...meta } = doc;
    const record: StoredFileRecord = { id: doc.id, meta, blob };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal in private browsing / quota restricted contexts
  }
}

export async function updateUserFileMetaInDb(doc: DocumentItem): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(doc.id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredFileRecord | undefined;
        if (!existing) {
          resolve();
          return;
        }
        const { dataUrl: _omit, ...meta } = doc;
        store.put({ ...existing, meta });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function deleteUserFileFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadUserFilesFromDb(): Promise<DocumentItem[]> {
  try {
    const db = await openDb();
    const records = await new Promise<StoredFileRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredFileRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    return records.map((rec) => ({
      ...rec.meta,
      dataUrl: rec.blob ? URL.createObjectURL(rec.blob) : undefined,
    }));
  } catch {
    return [];
  }
}
