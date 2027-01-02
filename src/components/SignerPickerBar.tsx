import React, { useEffect, useState } from 'react';
import { Check, PenTool } from 'lucide-react';
import {
  getConfiguredSigners,
  loadSignatureConfig,
  subscribeSignatureChanges,
  type ResolvedDocumentSigner,
  type SignerSlotId,
} from '../utils/signature';

interface SignerPickerBarProps {
  selectedSignerId: SignerSlotId | 'none';
  onSelect: (signerId: SignerSlotId | 'none') => void;
  label?: string;
  compact?: boolean;
  className?: string;
}

export const SignerPickerBar: React.FC<SignerPickerBarProps> = ({
  selectedSignerId,
  onSelect,
  label = 'التوقيع:',
  compact = false,
  className = '',
}) => {
  const [signers, setSigners] = useState<ResolvedDocumentSigner[]>(() =>
    getConfiguredSigners(loadSignatureConfig()),
  );

  useEffect(() => {
    const sync = () => {
      setSigners(getConfiguredSigners(loadSignatureConfig()));
    };
    return subscribeSignatureChanges(sync);
  }, []);

  const enabledSigners = signers.filter((s) => s.enabled);
  if (enabledSigners.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="اختيار الموقّع على الفاتورة"
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
        <PenTool className="w-3.5 h-3.5 text-[#c9a24b]" aria-hidden="true" />
        <span>{label}</span>
      </span>

      <div className="flex flex-wrap items-center gap-1">
        {enabledSigners.map((signer) => {
          const active = selectedSignerId === signer.id;
          return (
            <button
              key={signer.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(signer.id)}
              className={`inline-flex items-center gap-1 rounded-full border font-bold transition-colors cursor-pointer whitespace-nowrap ${
                compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1 text-xs'
              } ${
                active
                  ? 'border-[#c9a24b] bg-[#c9a24b] text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
              }`}
            >
              {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
              <span>{signer.displayName}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={selectedSignerId === 'none'}
          onClick={() => onSelect('none')}
          className={`inline-flex items-center rounded-full border font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1 text-xs'
          } ${
            selectedSignerId === 'none'
              ? 'border-slate-700 dark:border-slate-300 bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
          }`}
        >
          بدون
        </button>
      </div>
    </div>
  );
};
