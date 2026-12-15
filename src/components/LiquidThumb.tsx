import { useEffect, useRef } from 'react';
import { attachLens } from './lensEffect';

interface Props {
  index: number;
  className: string;
  /** العناصر القابلة للاختيار داخل الشريط */
  items: string;
  /** الحشوة الداخلية للشريط بالبكسل */
  pad?: number;
  /** عدد الخانات في الشريط */
  count?: number;
}

/** فقاعة زجاجية تتحول لعدسة انكسار سائلة أثناء الانتقال أو السحب بين التبويبات. */
export function LiquidThumb({ index, className, items, pad = 0, count = 4 }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(index);
  const prevCount = useRef(count);
  const current = useRef(index);
  current.current = index;
  const position = (i: number) =>
    pad ? `calc(${pad}px + ${i} * (100% - ${pad * 2}px) / ${count})` : `${(i * 100) / count}%`;
  const latestPositionRef = useRef(position);
  latestPositionRef.current = position;

  useEffect(() => (ref.current ? attachLens(ref.current) : undefined), []);

  useEffect(() => {
    const thumb = ref.current;
    const from = previous.current;
    const countChanged = prevCount.current !== count;
    previous.current = index;
    prevCount.current = count;
    if (!thumb || countChanged || from === index || from < 0 || index < 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const jump = Math.abs(index - from);
    const peakX = jump >= 2 ? 1.38 : 1.34;
    const peakY = jump >= 2 ? 1.56 : 1.52;

    thumb.classList.add('is-lens');
    const animation = thumb.animate(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${peakX}, ${peakY})`, offset: 0.28 },
        { transform: 'scale(1.24, 1.4)', offset: 0.58 },
        { transform: 'scale(.95, .97)', offset: 0.84 },
        { transform: 'scale(1)' },
      ],
      { duration: jump >= 2 ? 680 : 620, easing: 'ease-out' },
    );
    animation.onfinish = () => thumb.classList.remove('is-lens');
    return () => {
      animation.cancel();
      thumb.classList.remove('is-lens');
    };
  }, [index, count]);

  useEffect(() => {
    const thumb = ref.current;
    const bar = thumb?.parentElement;
    if (!thumb || !bar) return;

    let startX: number | null = null;
    let lastX = 0;
    let pressedSlot = -1;
    let dragged = false;
    let suppressUntil = 0;
    let tapFallbackTimer: number | null = null;
    let settleAnim: Animation | null = null;

    const clearTapTimer = () => {
      if (tapFallbackTimer !== null) {
        window.clearTimeout(tapFallbackTimer);
        tapFallbackTimer = null;
      }
    };

    const slot = (x: number) => {
      const rect = bar.getBoundingClientRect();
      if (!rect.width) return Math.max(0, current.current);
      const fromStart = getComputedStyle(bar).direction === 'rtl' ? rect.right - x : x - rect.left;
      return Math.min(count - 1, Math.max(0, (fromStart / rect.width) * count - 0.5));
    };

    const playSettle = (sx = 1.2, sy = 1.32) => {
      settleAnim?.cancel();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        thumb.classList.remove('is-lens');
        return;
      }
      thumb.classList.add('is-lens');
      const anim = thumb.animate(
        [
          { transform: `scale(${sx}, ${sy})` },
          { transform: 'scale(.96, .98)', offset: 0.65 },
          { transform: 'scale(1)' },
        ],
        { duration: 360, easing: 'cubic-bezier(.34,1.45,.5,1)' },
      );
      settleAnim = anim;
      anim.onfinish = () => {
        if (settleAnim === anim) settleAnim = null;
        thumb.classList.remove('is-lens');
      };
    };

    const move = (event: PointerEvent) => {
      if (startX === null) return;
      if (!dragged && Math.abs(event.clientX - startX) < 6) return;
      clearTapTimer();
      dragged = true;
      const dx = Math.abs(event.clientX - lastX);
      lastX = event.clientX;
      const stretch = Math.min(0.14, dx * 0.008);
      thumb.classList.add('is-lens', 'is-dragging');
      thumb.style.insetInlineStart = position(slot(event.clientX));
      thumb.style.transform = `scale(${(1.3 + stretch).toFixed(3)}, ${(1.5 - stretch * 0.4).toFixed(3)})`;
    };

    const end = (event: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      startX = null;
      thumb.classList.remove('is-pressed');
      thumb.style.transform = '';

      if (!dragged) {
        if (event.type !== 'pointerup') {
          thumb.classList.remove('is-lens');
          thumb.style.insetInlineStart = latestPositionRef.current(Math.max(0, current.current));
          return;
        }
        if (pressedSlot >= 0 && pressedSlot !== current.current) {
          // نترك العدسة نشطة لحظة عابرة حتى يستلمها تأثير تغيير الفهرس بدون وميض
          clearTapTimer();
          tapFallbackTimer = window.setTimeout(() => {
            thumb.classList.remove('is-lens');
            thumb.style.insetInlineStart = latestPositionRef.current(Math.max(0, current.current));
          }, 220);
        } else {
          playSettle(1.22, 1.34);
        }
        return;
      }

      dragged = false;
      suppressUntil = Date.now() + 350;
      thumb.classList.remove('is-dragging');
      const target = event.type === 'pointerup' ? Math.round(slot(event.clientX)) : current.current;

      if (target !== current.current) {
        thumb.style.insetInlineStart = latestPositionRef.current(Math.max(0, target));
        const targets = Array.from(bar.querySelectorAll<HTMLElement>(items)).filter(
          (el) => !thumb.contains(el),
        );
        targets[target]?.click();
        clearTapTimer();
        tapFallbackTimer = window.setTimeout(() => {
          thumb.classList.remove('is-lens');
        }, 720);
      } else {
        thumb.style.insetInlineStart = latestPositionRef.current(Math.max(0, current.current));
        playSettle(1.24, 1.36);
      }
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (!(event.target as HTMLElement).closest(items)) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      settleAnim?.cancel();
      clearTapTimer();
      startX = event.clientX;
      lastX = event.clientX;
      pressedSlot = Math.round(slot(event.clientX));
      thumb.classList.add('is-lens', 'is-pressed');
      thumb.style.insetInlineStart = position(pressedSlot);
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
      clearTapTimer();
      settleAnim?.cancel();
      startX = null;
      dragged = false;
      thumb.classList.remove('is-lens', 'is-pressed', 'is-dragging');
      thumb.style.transform = '';
      thumb.style.insetInlineStart = latestPositionRef.current(Math.max(0, current.current));
      bar.removeEventListener('pointerdown', down);
      bar.removeEventListener('click', click, true);
      bar.removeEventListener('dragstart', noNativeDrag);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [items, pad, count]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-liquid-thumb="true"
      className={className}
      style={{
        insetInlineStart: position(Math.max(0, index)),
        width: pad ? `calc((100% - ${pad * 2}px) / ${count})` : `${100 / count}%`,
        visibility: index < 0 ? 'hidden' : undefined,
      }}
    />
  );
}
