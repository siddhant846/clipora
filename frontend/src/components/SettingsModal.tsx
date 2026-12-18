import { useEffect, useState } from 'react';
import { FolderOpen, Loader2, RotateCcw, Save, Settings, X } from 'lucide-react';
import { getDownloadSettings, saveDownloadSettings } from '../services/api';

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
  const [pathInput, setPathInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    getDownloadSettings()
      .then((res) => {
        setPathInput(res.download_path || '');
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (targetPath: string | null) => {
    setSaving(true);
    try {
      const res = await saveDownloadSettings(targetPath);
      setPathInput(res.download_path || '');
      onPathUpdated(res.download_path);
      onNotify('success', res.message);
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save download path.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#262C38] bg-[#171C26] p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-[#26D9C3]" />
            <div>
              <h3 className="font-display text-lg font-bold text-white">Download Settings</h3>
              <p className="text-xs text-[#A0A7B5]">
                Choose a local folder where Clipora should save your downloaded videos & Shorts.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#A0A7B5] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium uppercase tracking-wider text-[#A0A7B5]">
            Save Folder Path
          </label>
          <div className="flex items-center gap-2 rounded-xl border border-[#262C38] bg-[#11151D] px-3 py-2.5 focus-within:border-[#7657FF]">
            <FolderOpen className="h-4 w-4 shrink-0 text-[#7657FF]" />
            <input
              type="text"
              value={pathInput}
              disabled={loading || saving}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="e.g. C:\Users\YourName\Videos\Clipora"
              className="w-full bg-transparent text-sm text-white placeholder-[#A0A7B5]/50 focus:outline-none"
            />
          </div>
          <p className="text-[11px] text-[#A0A7B5]">
            Leave empty to use your browser&apos;s default Downloads folder. When a valid folder path is set, Clipora saves a copy directly to that directory upon completion.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#262C38]">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(null)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#262C38] bg-[#11151D] px-3.5 py-2 text-xs font-medium text-[#A0A7B5] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Default</span>
          </button>

          <button
            type="button"
            disabled={saving || loading}
            onClick={() => handleSave(pathInput)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#7657FF] px-5 py-2 text-sm font-semibold text-white hover:bg-[#6747f5] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Save Path</span>
          </button>
        </div>
      </div>
    </div>
  );
}

