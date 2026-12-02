// Scroll → scene state. Sections carry data-stage (where the triangles are), data-aura
// ("aura,vortex,streak" weights) and data-shift / data-shift-m ("x,y", fractions of the screen to slide the
// picture by on wide and narrow screens). The scene reads `scrollTarget` every frame; nothing re-renders React.

export type SceneTarget = { stage: number; a: number; v: number; s: number; sx: number; sy: number };

type Anchor = SceneTarget & { y: number; top: number; bottom: number };

export const scrollTarget: SceneTarget = { stage: 0, a: 1, v: 0, s: 0, sx: 0, sy: 0 };

let anchors: Anchor[] = [];

// Whether any window onto the scene is on screen; when none is, the scene stops drawing.
let visible = true;
const listeners = new Set<() => void>();
export const sceneVisible = () => visible;
export function onSceneVisible(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const KEYS = ['stage', 'a', 'v', 's', 'sx', 'sy'] as const;

function measure() {
  const vh = window.innerHeight;
  const narrow = window.innerWidth < 760;
  anchors = [...document.querySelectorAll<HTMLElement>('[data-stage]')].map((el) => {
    const r = el.getBoundingClientRect();
    const top = r.top + window.scrollY;
    const [a, v, s] = (el.dataset.aura ?? '1,0,0').split(',').map(Number);
    const [sx, sy] = ((narrow ? el.dataset.shiftM : el.dataset.shift) ?? '0,0').split(',').map(Number);
    return { y: top + r.height / 2 - vh / 2, top, bottom: top + r.height, stage: Number(el.dataset.stage), a, v, s, sx, sy };
  });
  update();
}

function update() {
  if (!anchors.length) return;
  const y = window.scrollY;
  let t: SceneTarget = anchors[anchors.length - 1];
  if (y <= anchors[0].y) t = anchors[0];
  else {
    for (let i = 0; i < anchors.length - 1; i++) {
      const p = anchors[i];
      const q = anchors[i + 1];
      if (y < q.y) {
        const f = (y - p.y) / Math.max(q.y - p.y, 1);
        const e = f * f * (3 - 2 * f);
        t = Object.fromEntries(KEYS.map((k) => [k, p[k] + (q[k] - p[k]) * e])) as SceneTarget;
        break;
      }
    }
  }
  for (const k of KEYS) scrollTarget[k] = t[k];

  const vh = window.innerHeight;
  const now = anchors.some((a) => a.top < y + vh && a.bottom > y);
  if (now !== visible) {
    visible = now;
    listeners.forEach((cb) => cb());
  }
}

/** Start tracking scroll; returns a cleanup function. */
export function trackScroll(): () => void {
  const ro = new ResizeObserver(measure);
  ro.observe(document.body);
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', measure);
  measure();
  return () => {
    ro.disconnect();
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', measure);
  };
}
