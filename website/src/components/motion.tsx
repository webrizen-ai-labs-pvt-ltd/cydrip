// Text that arrives word by word out of a blur, and screens that drift at their own depth as you scroll.
import { createElement, type ReactNode, useEffect } from 'react';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A heading whose words tip up into place out of a blur, one after another, when it scrolls into view. */
export function Reveal({ as = 'h2', children, className }: { as?: 'h1' | 'h2' | 'p'; children: string; className?: string }) {
  const words = children.split(' ');
  return createElement(
    as,
    { className: ['reveal', className].filter(Boolean).join(' '), 'aria-label': children },
    words.map((w, i) => (
      <span key={i} aria-hidden="true">
        <span className="w" style={{ '--i': i } as React.CSSProperties}>
          {w}
        </span>
        {i < words.length - 1 ? ' ' : null}
      </span>
    )),
  );
}

/** Anything marked data-reveal fades in out of a blur once it scrolls into view. */
export function Fade({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <div data-reveal="" style={{ '--d': `${delay}ms` } as React.CSSProperties}>
      {children}
    </div>
  );
}

/** Wires up every .reveal and [data-reveal] on the page, and the [data-depth] parallax. */
export function useMotion() {
  useEffect(() => {
    const items = [...document.querySelectorAll<HTMLElement>('.reveal, [data-reveal]')];
    if (still()) {
      items.forEach((el) => el.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        }),
      { rootMargin: '0px 0px -12% 0px' },
    );
    // What's already on screen at load arrives straight away; the rest as it scrolls in.
    const vh = window.innerHeight;
    items.forEach((el) => {
      if (el.getBoundingClientRect().top < vh) el.classList.add('is-in');
      else io.observe(el);
    });

    // Parallax: --p runs from 1 (element below the middle of the screen) to -1 (above it).
    const deep = [...document.querySelectorAll<HTMLElement>('[data-depth]')];
    let frame = 0;
    const paint = () => {
      frame = 0;
      const vh = window.innerHeight;
      deep.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) return;
        const p = (r.top + r.height / 2 - vh / 2) / vh;
        el.style.setProperty('--p', Math.max(-1.5, Math.min(1.5, p)).toFixed(3));
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);
}
