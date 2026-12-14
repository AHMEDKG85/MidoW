import { useState } from 'react';
import { CustomerRecord } from '../types/optics';

const wa = (phone: string, text: string) => {
  const d = phone.replace(/\D/g, '');
  return `https://wa.me/${d.startsWith('0') ? `2${d}` : d}?text=${encodeURIComponent(text)}`;
};

/** شاشة النهارده: التسليمات، الباقي، إعادة الكشف، ورسالة العروض. */
export function TodayPanel({ customers, onPick }: { customers: CustomerRecord[]; onPick: (q: string) => void }) {
  const [tab, setTab] = useState('');
  const [offer, setOffer] = useState('عندنا عرض جديد في Mido Optics، نورنا.');
  const today = new Date().toLocaleDateString('en-CA');
  const yearAgo = Date.now() - 365 * 864e5;

  // آخر زيارة لكل عميل (الاسم + الرقم، علشان العيلة بتشترك في الرقم)
  const latest = new Map<string, CustomerRecord>();
  for (const c of customers) {
    const key = `${c.phone}|${c.name.trim()}`;
    const old = latest.get(key);
    if (!old || new Date(c.date) > new Date(old.date)) latest.set(key, c);
  }
  const all = [...latest.values()].filter((c) => c.phone);
  const groups = [
    { id: 'due', label: 'تسليمات', list: customers.filter((c) => !c.delivered && c.pickupDate && c.pickupDate.slice(0, 10) <= today),
      msg: () => 'بنفكرك بميعاد استلام نظارتك من Mido Optics.' },
    { id: 'money', label: 'عليهم باقي', list: customers.filter((c) => c.total > c.paid),
      msg: (c: CustomerRecord) => `بنفكرك إن الباقي على طلبك ${c.total - c.paid} جنيه.` },
    { id: 'exam', label: 'إعادة كشف', list: all.filter((c) => new Date(c.date).getTime() < yearAgo),
      msg: () => 'عدى سنة على آخر كشف، تعالى نطمن على نظرك.' },
    { id: 'offer', label: 'عروض', list: all, msg: () => offer },
  ];
  const open = groups.find((g) => g.id === tab);

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3 space-y-2">
      <div className="flex items-center justify-between text-sm font-bold"><span>النهارده</span></div>
      <div className="grid grid-cols-4 gap-1.5">
        {groups.map((g) => (
          <button key={g.id} type="button" aria-pressed={tab === g.id} onClick={() => setTab(tab === g.id ? '' : g.id)}
            className={`rounded-2xl py-2 text-[11px] border ${tab === g.id ? 'border-[#c9a24b]' : 'border-transparent'}`}>
            <b className="block text-lg text-[#c9a24b] tabular-nums">{g.list.length}</b>
            {g.label}
          </button>
        ))}
      </div>
      {tab === 'offer' && (
        <textarea value={offer} onChange={(e) => setOffer(e.target.value)} aria-label="رسالة العرض" rows={2} className="w-full border p-2 text-sm" />
      )}
      {open && (
        <ul className="max-h-64 overflow-y-auto text-sm">
          {open.list.length === 0 && <li className="py-2 opacity-60">مفيش حد هنا دلوقتي.</li>}
          {open.list.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 py-1.5">
              <button type="button" className="truncate text-start" onClick={() => onPick(c.phone || c.name)}>{c.name}</button>
              {c.phone && (
                <a href={wa(c.phone, `أهلاً ${c.name}، ${open.msg(c)}`)} target="_blank" rel="noopener noreferrer" className="text-emerald-500 font-bold shrink-0">واتساب</a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
