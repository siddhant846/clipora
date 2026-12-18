export interface SavedBrowserFolder {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
}

const DB_NAME = 'clipora_fs_db';
const STORE_NAME = 'folders';
const ACTIVE_KEY = 'clipora_active_browser_folder_id';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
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

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function listBrowserFolders(): Promise<SavedBrowserFolder[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as SavedBrowserFolder[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export function getActiveBrowserFolderId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function setActiveBrowserFolderId(id: string | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // ignore
  }
}

export async function pickAndSaveBrowserFolder(): Promise<SavedBrowserFolder | null> {
  if (!isDirectoryPickerSupported()) {
    throw new Error('Your browser does not support folder picking. Please use Chrome or Edge.');
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;

  const handle = await picker({ mode: 'readwrite' });
  const entry: SavedBrowserFolder = {
    id: crypto.randomUUID(),
    name: handle.name,
    handle,
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  setActiveBrowserFolderId(entry.id);
  return entry;
}

export async function removeBrowserFolder(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (getActiveBrowserFolderId() === id) {
    setActiveBrowserFolderId(null);
  }
}

export async function getActiveBrowserFolder(): Promise<SavedBrowserFolder | null> {
  const activeId = getActiveBrowserFolderId();
  if (!activeId) return null;
  const all = await listBrowserFolders();
  return all.find((f) => f.id === activeId) || null;
}

export async function saveBlobToActiveBrowserFolder(
  blob: Blob,
  filename: string
): Promise<string | null> {
  const folder = await getActiveBrowserFolder();
  if (!folder) return null;

  const permHandle = folder.handle as FileSystemDirectoryHandle & {
    queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
  };

  if (permHandle.queryPermission) {
    let state = await permHandle.queryPermission({ mode: 'readwrite' });
    if (state !== 'granted' && permHandle.requestPermission) {
      state = await permHandle.requestPermission({ mode: 'readwrite' });
    }
    if (state !== 'granted') return null;
  }

  const safeName = filename.replace(/[<>:"/\\|?*]+/g, '_') || 'clipora_download.mp4';
  const dotIdx = safeName.lastIndexOf('.');
  const stem = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName;
  const ext = dotIdx > 0 ? safeName.slice(dotIdx) : '';

  let finalName = safeName;
  let counter = 1;
  while (counter < 100) {
    try {
      await folder.handle.getFileHandle(finalName, { create: false });
      finalName = `${stem}_${counter}${ext}`;
      counter += 1;
    } catch {
      break;
    }
  }

  const fileHandle = await folder.handle.getFileHandle(finalName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return `${folder.name}/${finalName}`;
}

