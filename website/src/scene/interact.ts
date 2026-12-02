// Pointer, sparks and supernova: the parts of the scene that answer the mouse.
import { Color, Vector3 } from 'three';

export const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the pointer is (NDC) and how fast it moves, in screen widths per second. */
export const pointer = { x: 0, y: 0, cx: 0, cy: 0, on: false, speed: 0, lx: 0, ly: 0, lt: 0 };

/** Speed, in screen widths per second, that sets off a supernova. A fast flick across the screen. */
export const NOVA_SPEED = 3.2;

/**
 * heat: builds as the pointer speeds up and fades when it slows.
 * age: seconds since the last supernova (large when there hasn't been one).
 * at: where it went off, in the aura's screen units; world: the same point in the scene.
 */
export const nova = { heat: 0, age: 99, at: { x: 0, y: 0 }, world: new Vector3(), pending: false };

/** The flash, 1 the moment a supernova goes off and fading to 0 over about 0.7 s. */
export const flash = () => (nova.age < 0.7 ? (1 - nova.age / 0.7) ** 2 : 0);

/** Pointer position in the aura shader's units: centred, measured in screen heights. */
export const toAura = (cx: number, cy: number) => ({
  x: (cx - window.innerWidth / 2) / window.innerHeight,
  y: (window.innerHeight / 2 - cy) / window.innerHeight,
});

if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    const now = performance.now();
    if (pointer.on && now > pointer.lt) {
      const dt = Math.max((now - pointer.lt) / 1000, 0.008);
      const widths = Math.hypot(e.clientX - pointer.lx, e.clientY - pointer.ly) / window.innerWidth;
      pointer.speed = Math.max(pointer.speed * 0.7, Math.min(widths / dt, 20));
    }
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    pointer.cx = e.clientX;
    pointer.cy = e.clientY;
    pointer.lx = e.clientX;
    pointer.ly = e.clientY;
    pointer.lt = now;
    pointer.on = true;
  });
  const off = () => {
    pointer.on = false;
    pointer.speed = 0;
  };
  document.documentElement.addEventListener('pointerleave', off);
  window.addEventListener('blur', off);
}

// ---------------------------------------------------------------- sparks
export const MAX_SPARKS = 900;

/** A ring buffer of spark particles, drawn by <Sparks /> and fed by emit(). */
export const sparks = {
  pos: new Float32Array(MAX_SPARKS * 3),
  vel: new Float32Array(MAX_SPARKS * 3),
  col: new Float32Array(MAX_SPARKS * 3),
  alpha: new Float32Array(MAX_SPARKS),
  size: new Float32Array(MAX_SPARKS),
  life: new Float32Array(MAX_SPARKS),
  max: new Float32Array(MAX_SPARKS),
  next: 0,
};

const white = new Color(1, 1, 1);
const tmp = new Color();

/** Throw `n` sparks from `at`, tinted by `color`, flying out at about `speed` units a second. */
export function emit(at: Vector3, color: Color, n: number, speed: number, bias?: Vector3) {
  for (let k = 0; k < n; k++) {
    const i = sparks.next;
    sparks.next = (i + 1) % MAX_SPARKS;
    // A random direction on the sphere, leaning along `bias` when given (sparks fly the way of the hit).
    const u = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    let x = r * Math.cos(t);
    let y = r * Math.sin(t);
    let z = u;
    if (bias) {
      x += bias.x * 0.8;
      y += bias.y * 0.8;
      z += bias.z * 0.8;
    }
    const v = speed * (0.35 + Math.random() * 0.9);
    sparks.pos.set([at.x, at.y, at.z], i * 3);
    sparks.vel.set([x * v, y * v, z * v], i * 3);
    // Mostly white-hot, cooling into the link's colour.
    tmp.copy(color).lerp(white, Math.random() * 0.7);
    sparks.col.set([tmp.r * 1.6, tmp.g * 1.6, tmp.b * 1.6], i * 3);
    sparks.size[i] = 0.5 + Math.random() * 1.1;
    sparks.max[i] = sparks.life[i] = 0.3 + Math.random() * 0.7;
  }
}
