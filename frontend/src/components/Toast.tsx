import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types/media';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon =
            t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
          const borderColor =
            t.type === 'success'
              ? 'border-[#22C55E]/40'
              : t.type === 'error'
              ? 'border-[#EF4444]/40'
              : 'border-[#7657FF]/40';
          const iconColor =
            t.type === 'success'
              ? 'text-[#22C55E]'
              : t.type === 'error'
              ? 'text-[#EF4444]'
              : 'text-[#26D9C3]';

          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl bg-[#171C26]/95 backdrop-blur-md border ${borderColor} p-3.5 shadow-2xl`}
            >
              <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
              <p className="text-sm text-white/95 leading-snug flex-1">{t.message}</p>
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                className="text-[#A0A7B5] hover:text-white transition-colors"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

