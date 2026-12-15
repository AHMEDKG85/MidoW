import React, { useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { THEMES, applyTheme, getSavedThemeId } from '../themes';

export const ThemePicker: React.FC = () => {
  const [active, setActive] = useState(getSavedThemeId);

  const choose = (id: string) => {
    applyTheme(id);
    setActive(id);
  };

  return (
    <article
      aria-label="ثيم التطبيق"
      className="lg-customer-card rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3"
    >
      <h2 className="text-base font-extrabold flex items-center gap-2">
        <Palette className="w-5 h-5 text-[#c9a24b]" />
        <span>ثيم التطبيق</span>
      </h2>
      <div role="radiogroup" aria-label="اختيار الثيم" className="grid grid-cols-4 sm:grid-cols-7 gap-2">
        {THEMES.map((t) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => choose(t.id)}
              className={`lg-tile flex flex-col items-center gap-1.5 rounded-2xl border py-2.5 px-1 text-[11px] font-bold cursor-pointer ${
                selected
                  ? 'border-[#c9a24b] text-[#8f6c1e] dark:text-[#e8cf8b]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span
                className="relative grid place-items-center w-9 h-9 rounded-full border border-white/70"
                style={{
                  background: `radial-gradient(circle at 30% 25%, rgba(255,255,255,.85), transparent 45%), linear-gradient(135deg, ${t.accent}, rgb(${t.glow1.join(',')}))`,
                  boxShadow: `inset 0 1.5px 1.5px rgba(255,255,255,.8), 0 6px 14px -6px ${t.accent}`,
                }}
              >
                {selected && <Check className="w-4 h-4 text-white drop-shadow" />}
              </span>
              <span>{t.name}</span>
            </button>
          );
        })}
      </div>
    </article>
  );
};
