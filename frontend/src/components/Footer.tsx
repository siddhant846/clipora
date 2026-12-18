import { useState } from 'react';
import { Scissors, X } from 'lucide-react';
import { BRAND } from '../config/brand';

export function Footer() {
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  return (
    <footer className="border-t border-[#262C38] bg-[#0B0D12] py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-[#262C38]">
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#7657FF] to-[#26D9C3]">
                <Scissors className="h-4 w-4 text-white" />
              </div>
              <span className="font-display text-lg font-bold text-white">
                {BRAND.name}
              </span>
            </div>
            <p className="text-sm text-[#A0A7B5] max-w-md leading-relaxed">
              {BRAND.description}
            </p>
            <p className="text-xs text-[#A0A7B5]/80 leading-relaxed max-w-md">
              <strong>Responsible Use:</strong> Clipora is intended solely for downloading
              publicly accessible content that you own, have permission to save, or are
              legally allowed to access.
            </p>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold text-white mb-3">
              Navigation
            </h4>
            <ul className="space-y-2 text-sm text-[#A0A7B5]">
              <li><a href="#home" className="hover:text-white transition-colors">Home</a></li>
              <li><a href="#how-it-works" className="hover:text-white transition-colors">How It Works</a></li>
              <li><a href="#platforms" className="hover:text-white transition-colors">Supported Platforms</a></li>
              <li><a href="#features" className="hover:text-white transition-colors">Features</a></li>
              <li><a href="#faq" className="hover:text-white transition-colors">FAQ</a></li>
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold text-white mb-3">
              Supported Platforms
            </h4>
            <ul className="space-y-2 text-sm text-[#A0A7B5]">
              <li>YouTube & Shorts</li>
              <li>Vimeo & Dailymotion</li>
              <li>Reddit & X (Twitter)</li>
              <li>TikTok, Instagram & Facebook (Public)</li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#A0A7B5]">
          <p>© {new Date().getFullYear()} {BRAND.name}. All rights reserved.</p>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-white transition-colors"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-white transition-colors"
            >
              Terms of Service
            </button>
          </div>
        </div>
      </div>

      {legalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#262C38] bg-[#171C26] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="text-[#A0A7B5] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {legalModal === 'privacy' ? (
              <p className="text-sm text-[#A0A7B5] leading-relaxed">
                Clipora does not require accounts or store personal profiles. Submitted URLs are
                processed in memory solely to extract metadata or render your requested file.
                Temporary media files are automatically deleted from the server after a short
                retention period. Optional download history is stored locally in your browser.
              </p>
            ) : (
              <p className="text-sm text-[#A0A7B5] leading-relaxed">
                By using Clipora, you agree to process only content that you own, have
                permission to download, or are legally permitted to access. Clipora does not
                bypass DRM, authentication walls, or paywalls.
              </p>
            )}
          </div>
        </div>
      )}
    </footer>
  );
}

