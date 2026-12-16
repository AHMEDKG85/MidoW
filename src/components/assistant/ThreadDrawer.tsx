import React from 'react';
import { MessageSquarePlus, MessagesSquare, Trash2, X } from 'lucide-react';
import type { AssistantThreadRecord } from '../../utils/assistantStorage';

interface ThreadDrawerProps {
  open: boolean;
  threads: AssistantThreadRecord[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onClose: () => void;
}

export const ThreadDrawer: React.FC<ThreadDrawerProps> = ({
  open,
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="region"
      aria-label="سجل المحادثات"
      className="border-b border-slate-200/80 dark:border-slate-700/70 bg-white/85 dark:bg-[#101c28]/90 px-3 py-2.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
          <MessagesSquare className="w-4 h-4 text-[#c9a24b]" />
          <span>سجل المحادثات ({threads.length})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onNewThread();
              onClose();
            }}
            className="h-7 px-2.5 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>محادثة جديدة</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق السجل"
            className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
        {threads.map((thr) => {
          const isActive = thr.id === activeThreadId;
          return (
            <div
              key={thr.id}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                isActive
                  ? 'border-[#c9a24b] bg-[#f9f3e3] dark:bg-[#242017] text-[#8f6c1e] dark:text-[#e8cf8b]'
                  : 'border-slate-200/80 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectThread(thr.id);
                  onClose();
                }}
                className="flex-1 min-w-0 text-start cursor-pointer"
              >
                <div className="font-bold truncate" dir="auto">
                  {thr.title || 'محادثة جديدة'}
                </div>
                <div className="text-[10px] opacity-75 tabular-nums">
                  {thr.messages.length} رسالة · {new Date(thr.updatedAtMs).toLocaleDateString('ar-EG')}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onDeleteThread(thr.id)}
                aria-label="حذف المحادثة"
                className="w-7 h-7 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-500 hover:text-rose-600 grid place-items-center shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
