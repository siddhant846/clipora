import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  FolderPlus,
  Globe,
  Loader2,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { getDownloadSettings, saveDownloadSettings } from '../services/api';
import {
  type SavedBrowserFolder,
  getActiveBrowserFolderId,
  isDirectoryPickerSupported,
  listBrowserFolders,
  pickAndSaveBrowserFolder,
  removeBrowserFolder,
  setActiveBrowserFolderId,
} from '../utils/localFolder';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onPathUpdated: (path: string | null) => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  onNotify,
  onPathUpdated,
}: SettingsModalProps) {
  const [newPath, setNewPath] = useState('');
  const [savedPaths, setSavedPaths] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);

  const [browserFolders, setBrowserFolders] = useState<SavedBrowserFolder[]>([]);
  const [activeBrowserId, setActiveBrowserId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refreshBrowserFolders = async () => {
    try {
      const list = await listBrowserFolders();
      setBrowserFolders(list);
      setActiveBrowserId(getActiveBrowserFolderId());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    Promise.all([
      getDownloadSettings()
        .then((res) => {
          setSavedPaths(res.download_paths || []);
          setActivePath(res.active_download_path || res.download_path || null);
        })
        .catch(() => {}),
      refreshBrowserFolders(),
    ]).finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const persistServer = async (nextPaths: string[], nextActive: string | null) => {
    setSaving(true);
    try {
      const res = await saveDownloadSettings({
        download_paths: nextPaths,
        active_download_path: nextActive,
      });
      setSavedPaths(res.download_paths);
      setActivePath(res.active_download_path);
      if (res.active_download_path) {
        setActiveBrowserFolderId(null);
        setActiveBrowserId(null);
      }
      onPathUpdated(res.active_download_path || activeBrowserId);
      if (res.message) onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update download paths.');
    } finally {
      setSaving(false);
    }
  };

  const handleBrowsePcFolder = async () => {
    try {
      const folder = await pickAndSaveBrowserFolder();
      if (folder) {
        await refreshBrowserFolders();
        setActivePath(null);
        onPathUpdated(folder.name);
        onNotify('success', `Downloads will save directly to "${folder.name}" on your PC.`);
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      onNotify('error', err instanceof Error ? err.message : 'Could not access folder.');
    }
  };

  const handleSelectBrowserFolder = (folder: SavedBrowserFolder) => {
    setActiveBrowserFolderId(folder.id);
    setActiveBrowserId(folder.id);
    setActivePath(null);
    onPathUpdated(folder.name);
    onNotify('success', `Active save folder: "${folder.name}"`);
  };

  const handleDeleteBrowserFolder = async (id: string) => {
    await removeBrowserFolder(id);
    await refreshBrowserFolders();
    onPathUpdated(getActiveBrowserFolderId() || activePath);
  };

  const handleAddServerPath = async () => {
    const trimmed = newPath.trim();
    if (!trimmed) return;
    await persistServer([...savedPaths, trimmed], trimmed);
    setNewPath('');
  };

  const handleRemoveServerPath = async (target: string) => {
    const nextPaths = savedPaths.filter((p) => p !== target);
    const nextActive = activePath === target ? null : activePath;
    await persistServer(nextPaths, nextActive);
  };

  const isDefaultActive = activePath === null && activeBrowserId === null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-[#262C38] bg-[#171C26] p-6 shadow-2xl space-y-5 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-[#26D9C3]" />
            <div>
              <h3 className="font-display text-lg font-bold text-white">Download Path Settings</h3>
              <p className="text-xs text-[#A0A7B5]">
                Pick local folders on your computer or manage saved paths.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Browse PC Folder (Works on Firebase Hosting & Localhost!) */}
        {isDirectoryPickerSupported() && (
          <button
            type="button"
            onClick={handleBrowsePcFolder}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7657FF] to-[#26D9C3] px-4 py-3 text-sm font-bold text-white shadow-lg hover:opacity-95 transition-opacity"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Browse &amp; Add Folder on This PC</span>
          </button>
        )}

        {/* Manual path input (for local backend) */}
        <div className="flex gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2.5 focus-within:border-[#7657FF]">
            <FolderOpen className="h-4 w-4 shrink-0 text-[#7657FF]" />
            <input
              type="text"
              value={newPath}
              disabled={loading || saving}
              onChange={(e) => setNewPath(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddServerPath()}
              placeholder="Or enter local server path (when running locally)"
              className="w-full bg-transparent text-xs sm:text-sm text-white placeholder-[#A0A7B5]/50 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={loading || saving || !newPath.trim()}
            onClick={handleAddServerPath}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-4 py-2.5 text-sm font-semibold text-white hover:border-[#7657FF] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>Add</span>
          </button>
        </div>

        {/* Saved paths list */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setActiveBrowserFolderId(null);
              setActiveBrowserId(null);
              persistServer(savedPaths, null);
              onPathUpdated(null);
            }}
            className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
              isDefaultActive
                ? 'border-[#26D9C3] bg-[#26D9C3]/10'
                : 'border-[#262C38] bg-[#11151D] hover:border-[#363E4F]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Globe className="h-4 w-4 text-[#26D9C3]" />
              <div>
                <p className="text-sm font-medium text-white">Browser Default Folder</p>
                <p className="text-[11px] text-[#A0A7B5]">
                  Save via your browser&apos;s standard Downloads directory
                </p>
              </div>
            </div>
            {isDefaultActive && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#26D9C3]/20 px-2 py-0.5 text-[11px] font-semibold text-[#26D9C3]">
                <CheckCircle2 className="h-3 w-3" />
                Active
              </span>
            )}
          </button>

          {browserFolders.map((folder) => {
            const isActive = activeBrowserId === folder.id;
            return (
              <div
                key={folder.id}
                onClick={() => handleSelectBrowserFolder(folder)}
                className={`cursor-pointer flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                  isActive
                    ? 'border-[#26D9C3] bg-[#26D9C3]/10'
                    : 'border-[#262C38] bg-[#11151D] hover:border-[#363E4F]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <FolderOpen className="h-4 w-4 shrink-0 text-[#26D9C3]" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{folder.name}</p>
                    <p className="text-[11px] text-[#A0A7B5]">PC Folder (Direct Browser Save)</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#26D9C3]/20 px-2 py-0.5 text-[11px] font-semibold text-[#26D9C3]">
                      <CheckCircle2 className="h-3 w-3" />
                      Active
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteBrowserFolder(folder.id);
                    }}
                    className="rounded-lg p-1.5 text-[#A0A7B5] hover:bg-[#171C26] hover:text-[#EF4444]"
                    title="Remove folder"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}

          {savedPaths.map((p) => {
            const isActive = activePath === p && activeBrowserId === null;
            return (
              <div
                key={p}
                onClick={() => !saving && persistServer(savedPaths, p)}
                className={`cursor-pointer flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                  isActive
                    ? 'border-[#7657FF] bg-[#7657FF]/10'
                    : 'border-[#262C38] bg-[#11151D] hover:border-[#363E4F]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <FolderOpen className="h-4 w-4 shrink-0 text-[#7657FF]" />
                  <span className="text-xs sm:text-sm font-mono text-white truncate" title={p}>
                    {p}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#7657FF]/25 px-2 py-0.5 text-[11px] font-semibold text-[#C4B5FD]">
                      <CheckCircle2 className="h-3 w-3" />
                      Active
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveServerPath(p);
                    }}
                    className="rounded-lg p-1.5 text-[#A0A7B5] hover:bg-[#171C26] hover:text-[#EF4444]"
                    title="Remove path"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-3 border-t border-[#262C38]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#262C38] bg-[#11151D] px-5 py-2 text-sm font-medium text-white hover:border-[#363E4F]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
