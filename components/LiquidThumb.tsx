import { useEffect, useRef } from 'react';
import { attachLens } from './lensEffect';

interface Props {
  index: number;
  className: string;
  /** العناصر القابلة للاختيار داخل الشريط */
  items: string;
  /** الحشوة الداخلية للشريط بالبكسل */
  pad?: number;
}

/** فقاعة زجاجية تتحول لعدسة أثناء الانتقال، ويمكن سحبها بين أربعة تبويبات. */
export function LiquidThumb({ index, className, items, pad = 0 }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(index);
  const current = useRef(index);
  current.current = index;
  const position = (i: number) => (pad ? `calc(${pad}px + ${i} * (100% - ${pad * 2}px) / 4)` : `${i * 25}%`);

  useEffect(() => (ref.current ? attachLens(ref.current) : undefined), []);

  useEffect(() => {
    const thumb = ref.current;
    const from = previous.current;
    previous.current = index;
    if (!thumb || from === index || from < 0 || index < 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    thumb.classList.add('is-lens');
    const animation = thumb.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.34, 1.55)', offset: 0.3 },
        { transform: 'scale(1.24, 1.42)', offset: 0.6 },
        { transform: 'scale(.95, .97)', offset: 0.85 },
        { transform: 'scale(1)' },
      ],
      { duration: 640, easing: 'ease-out' },
    );
    animation.onfinish = () => thumb.classList.remove('is-lens');
    return () => {
      animation.cancel();
      thumb.classList.remove('is-lens');
    };
  }, [index]);

  useEffect(() => {
    const thumb = ref.current;
    const bar = thumb?.parentElement;
    if (!thumb || !bar) return;
    let startX: number | null = null;
    let dragged = false;
    let suppressUntil = 0;

    const slot = (x: number) => {
      const rect = bar.getBoundingClientRect();
      const fromStart = getComputedStyle(bar).direction === 'rtl' ? rect.right - x : x - rect.left;
      return Math.min(3, Math.max(0, (fromStart / rect.width) * 4 - 0.5));
    };
    const move = (event: PointerEvent) => {
      if (startX === null || (!dragged && Math.abs(event.clientX - startX) < 8)) return;
      dragged = true;
      thumb.classList.add('is-lens', 'is-dragging');
      thumb.style.insetInlineStart = position(slot(event.clientX));
    };
    const end = (event: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      startX = null;
      thumb.classList.remove('is-pressed');
      if (!dragged) {
        thumb.classList.remove('is-lens');
        if (event.type !== 'pointerup') thumb.style.insetInlineStart = position(Math.max(0, current.current));
        return;
      }
      dragged = false;
      suppressUntil = Date.now() + 350;
      thumb.classList.remove('is-lens', 'is-dragging');
      const target = event.type === 'pointerup' ? Math.round(slot(event.clientX)) : current.current;
      thumb.style.insetInlineStart = position(Math.max(0, current.current));
      if (target !== current.current) Array.from(bar.querySelectorAll<HTMLElement>(items)).filter((el) => !thumb.contains(el))[target]?.click();
    };
    const down = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest(items)) return;
      startX = event.clientX;
      thumb.classList.add('is-lens', 'is-pressed');
      thumb.style.insetInlineStart = position(Math.round(slot(event.clientX)));
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    };
    // يمنع الضغطة التي يطلقها المتصفح بعد السحب
    const click = (event: MouseEvent) => {
      if (event.isTrusted && Date.now() < suppressUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const noNativeDrag = (event: Event) => event.preventDefault();
    bar.addEventListener('pointerdown', down);
    bar.addEventListener('click', click, true);
    bar.addEventListener('dragstart', noNativeDrag);
    return () => {
      bar.removeEventListener('pointerdown', down);
      bar.removeEventListener('click', click, true);
      bar.removeEventListener('dragstart', noNativeDrag);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [items, pad]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={className}
      style={{ insetInlineStart: position(Math.max(0, index)), visibility: index < 0 ? 'hidden' : undefined }}
    />
  );
}
