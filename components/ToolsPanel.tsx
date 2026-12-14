import { useState } from 'react';
import { CustomerRecord } from '../types/optics';
import { resolveInvoiceProfileId } from '../utils/family';

const LENSES = [
  ['عادية (نظر واحد)', 'مقاس واحد للمسافات أو للقراءة.'],
  ['ضد الانعكاس', 'بتقلل اللمعة، فالرؤية أوضح خصوصاً بالليل.'],
  ['فلتر الضوء الأزرق', 'بتفلتر جزء من الضوء الأزرق اللي طالع من الشاشات.'],
  ['متغيرة اللون (فوتوكروميك)', 'بتغمق في الشمس وتفتح جوه.'],
  ['مضغوطة (High Index)', 'أرفع وأخف للمقاسات العالية.'],
  ['بروجريسيف', 'بعيد ووسط وقريب في عدسة واحدة من غير خط.'],
];
const THEMES = [['', '#4e84dc', 'أزرق'], ['emerald', '#1fa37a', 'أخضر'], ['violet', '#8b6be0', 'بنفسجي'], ['rose', '#d9648a', 'وردي']];

const setColor = (id: string) => {
  document.documentElement.dataset.lgTheme = id;
  try {
    localStorage.setItem('mido_theme_color', id);
  } catch {
    // التخزين غير متاح
  }
};

const sendWarranty = (c: CustomerRecord) => {
  const months = window.prompt('مدة الضمان بالشهور؟');
  if (!months || !Number(months)) return;
  const text = `كارت ضمان Mido Optics\nالعميل: ${c.name}\nتاريخ الشراء: ${new Date(c.date).toLocaleDateString('ar-EG')}\nالشمبر: ${c.frame}\nالعدسات: ${c.lens}\nمدة الضمان: ${Number(months)} شهر`;
  const d = c.phone.replace(/\D/g, '');
  window.open(`https://wa.me/${d.startsWith('0') ? `2${d}` : d}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
};

/** وضع الكاونتر السريع، كارت الضمان، وضع العرض للعميل، وألوان الخلفية. */
export function ToolsPanel({ customers, onNew, onProfile }: {
  customers: CustomerRecord[];
  onNew: () => void;
  onProfile?: (profileId: string, tab?: 'invoices') => void;
}) {
  const [mode, setMode] = useState('');
  const [phone, setPhone] = useState('');
  const digits = phone.replace(/[٠-٩]/g, (n) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(n))).replace(/\D/g, '');
  const found = digits.length >= 4
    ? customers.filter((c) => c.phone.includes(digits)).sort((a, b) => +new Date(b.date) - +new Date(a.date)).slice(0, 4)
    : [];
  const btn = 'rounded-full px-3 py-2 border border-[#c9a24b]/50 text-xs font-bold';

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={`${btn} flex-1`} aria-pressed={mode === 'counter'} onClick={() => setMode(mode === 'counter' ? '' : 'counter')}>الكاونتر السريع</button>
        <button type="button" className={`${btn} flex-1`} onClick={() => setMode('show')}>اعرض للعميل</button>
        <button type="button" className={btn} aria-label="ألوان الخلفية" onClick={() => setMode(mode === 'color' ? '' : 'color')}>🎨</button>
      </div>

      {mode === 'color' && (
        <div className="flex gap-3 justify-center p-2">
          {THEMES.map(([id, color, label]) => (
            <button key={id} type="button" aria-label={label} title={label} onClick={() => setColor(id)} className="w-9 h-9 rounded-full" style={{ background: color }} />
          ))}
        </div>
      )}

      {mode === 'counter' && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3 space-y-2">
          <input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم العميل" aria-label="رقم العميل" className="w-full h-14 text-center text-2xl border" />
          {found.map((c) => (
            <div key={c.id} className="text-sm space-y-1 border-b border-slate-500/20 pb-2">
              <p className="font-bold">{c.name}{c.total > c.paid && ` · باقي ${c.total - c.paid}`}</p>
              <p className="text-xs opacity-70">{new Date(c.date).toLocaleDateString('ar-EG')} · {c.frame} · {c.lens}</p>
              <p className="text-xs" dir="ltr">R: {c.r.slice(0, 3).join(' / ')} | L: {c.l.slice(0, 3).join(' / ')}</p>
              <div className="flex gap-2">
                <button type="button" className={btn} onClick={() => onProfile?.(resolveInvoiceProfileId(c), 'invoices')}>ملفه</button>
                <button type="button" className={btn} onClick={() => sendWarranty(c)}>كارت الضمان</button>
              </div>
            </div>
          ))}
          <button type="button" className={`${btn} w-full`} onClick={onNew}>عميل جديد</button>
        </div>
      )}

      {mode === 'show' && (
        <div className="fixed inset-0 z-50 bg-black/70 overflow-y-auto p-4" role="dialog" aria-label="أنواع العدسات">
          <div className="max-w-md mx-auto space-y-2">
            <button type="button" className={`${btn} w-full text-white`} onClick={() => setMode('')}>إغلاق</button>
            {LENSES.map(([name, text]) => (
              <div key={name} className="rounded-3xl p-4 bg-white dark:bg-[#15232f]">
                <p className="text-lg font-bold">{name}</p>
                <p className="text-sm opacity-80">{text}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
