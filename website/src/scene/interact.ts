// Pointer and impact effects: the parts of the scene that answer the mouse.
// Sparks are hot metal: motion-blurred streaks that cool from white through yellow and orange to red,
// fall under gravity and sometimes burst. Impacts add a lens flare, an electric arc between the links that
// met, a refractive shockwave and a camera kick. A very fast swipe does all of it at once, much bigger.
import { Vector3 } from 'three';

export const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the pointer is (NDC) and how fast it moves, in screen widths per second. */
export const pointer = { x: 0, y: 0, cx: 0, cy: 0, on: false, speed: 0, lx: 0, ly: 0, lt: 0 };

/** Speed, in screen widths per second, that sets off a supernova: a fast flick across the screen. */
export const NOVA_SPEED = 3.2;

/**
 * pull: 1 while the pointer is moving, easing back to 0 over a second or two once it stops. In the hero
 * it draws the orbiting links in around the pointer, where they crowd and clash.
 */
export const swarm = { pull: 0 };

/** heat builds as the pointer speeds up; age counts seconds since the last supernova. */
export const nova = { heat: 0, age: 99, pending: false };

/** 1 the moment a supernova goes off, fading to 0 over 0.4 s. Drives the links' glow, not the screen. */
export const flash = () => (nova.age < 0.4 ? (1 - nova.age / 0.4) ** 2 : 0);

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
    pointer.cx = pointer.lx = e.clientX;
    pointer.cy = pointer.ly = e.clientY;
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

/** Positions of the seven links this frame, so arcs can stay attached to them. */
export const links = Array.from({ length: 7 }, () => new Vector3());

/** Camera kick: set on impact, decays in the camera rig. */
export const shake = { amount: 0 };
export const kick = (a: number) => {
  if (!reduceMotion) shake.amount = Math.min(1, Math.max(shake.amount, a));
};

// ---------------------------------------------------------------- sparks
export const MAX_SPARKS = 1400;

export const sparks = {
  pos: new Float32Array(MAX_SPARKS * 3),
  vel: new Float32Array(MAX_SPARKS * 3),
  /** Life left as a fraction, 1 at birth; 0 means the slot is free. Read by the shader. */
  t: new Float32Array(MAX_SPARKS),
  life: new Float32Array(MAX_SPARKS),
  max: new Float32Array(MAX_SPARKS),
  size: new Float32Array(MAX_SPARKS),
  /** How hot it starts, 0..1: white-hot sparks stay bright longer. */
  heat: new Float32Array(MAX_SPARKS),
  split: new Uint8Array(MAX_SPARKS),
  next: 0,
};

const rnd = new Vector3();

type SparkOpts = {
  /** Spray along the surface whose normal this is (sparks skid off a contact, they don't fly back into it). */
  normal?: Vector3;
  /** Lean the spray this way. */
  bias?: Vector3;
  heat?: number;
  life?: number;
  size?: number;
};

/** Throw `n` sparks from `at` at about `speed` scene units a second. */
export function emitSparks(at: Vector3, n: number, speed: number, o: SparkOpts = {}) {
  for (let k = 0; k < n; k++) {
    const i = sparks.next;
    sparks.next = (i + 1) % MAX_SPARKS;
    // Random direction on the sphere…
    const u = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    rnd.set(r * Math.cos(a), r * Math.sin(a), u);
    // …flattened onto the contact surface, then leaned.
    if (o.normal) rnd.addScaledVector(o.normal, -rnd.dot(o.normal) * 0.85);
    if (o.bias) rnd.addScaledVector(o.bias, 0.9);
    rnd.normalize();
    // Most sparks are slowish; a few are very fast, which is what makes a spray look real.
    const v = speed * (0.25 + Math.pow(Math.random(), 2.2) * 1.5);
    sparks.pos.set([at.x, at.y, at.z], i * 3);
    sparks.vel.set([rnd.x * v, rnd.y * v + speed * 0.15, rnd.z * v], i * 3);
    const life = (o.life ?? 0.8) * (0.35 + Math.random() * 0.9);
    sparks.life[i] = sparks.max[i] = life;
    sparks.t[i] = 1;
    sparks.heat[i] = Math.min(1, (o.heat ?? 1) * (0.75 + Math.random() * 0.35));
    sparks.size[i] = (o.size ?? 1) * (0.9 + Math.random() * 1.3);
    sparks.split[i] = 0;
  }
}

/** Advance every spark. Some burst into smaller ones halfway through their flight, as burning metal does. */
export function stepSparks(dt: number): boolean {
  const drag = Math.exp(-1.5 * dt);
  const g = 7.5 * dt;
  let alive = false;
  for (let i = 0; i < MAX_SPARKS; i++) {
    if (sparks.life[i] <= 0) {
      sparks.t[i] = 0;
      continue;
    }
    alive = true;
    sparks.life[i] -= dt;
    const k = i * 3;
    sparks.vel[k] *= drag;
    sparks.vel[k + 1] = sparks.vel[k + 1] * drag - g;
    sparks.vel[k + 2] *= drag;
    sparks.pos[k] += sparks.vel[k] * dt;
    sparks.pos[k + 1] += sparks.vel[k + 1] * dt;
    sparks.pos[k + 2] += sparks.vel[k + 2] * dt;
    const t = Math.max(0, sparks.life[i] / sparks.max[i]);
    sparks.t[i] = t;
    if (!sparks.split[i] && t < 0.6 && t > 0.2 && Math.random() < 0.025) {
      sparks.split[i] = 1;
      rnd.set(sparks.pos[k], sparks.pos[k + 1], sparks.pos[k + 2]);
      const bias = new Vector3(sparks.vel[k], sparks.vel[k + 1], sparks.vel[k + 2]).multiplyScalar(0.15);
      emitSparks(rnd.clone(), 3, 2.2, { bias, heat: sparks.heat[i] * 0.9, life: 0.35, size: 0.6 });
    }
  }
  return alive;
}

// ---------------------------------------------------------------- flares
export const MAX_FLARES = 32;

export const flares = {
  pos: new Float32Array(MAX_FLARES * 3),
  /** Life left as a fraction; 0 is free. */
  t: new Float32Array(MAX_FLARES),
  life: new Float32Array(MAX_FLARES),
  max: new Float32Array(MAX_FLARES),
  /** Size in CSS pixels. */
  size: new Float32Array(MAX_FLARES),
  power: new Float32Array(MAX_FLARES),
  tint: new Float32Array(MAX_FLARES * 3),
  next: 0,
};

/** A lens flare at an impact: a white-hot point with a horizontal anamorphic streak. */
export function emitFlare(at: Vector3, sizePx: number, power: number, tint: [number, number, number], life = 0.16) {
  const i = flares.next;
  flares.next = (i + 1) % MAX_FLARES;
  flares.pos.set([at.x, at.y, at.z], i * 3);
  flares.tint.set(tint, i * 3);
  flares.size[i] = sizePx;
  flares.power[i] = power;
  flares.life[i] = flares.max[i] = life;
  flares.t[i] = 1;
}

export function stepFlares(dt: number) {
  for (let i = 0; i < MAX_FLARES; i++) {
    if (flares.life[i] <= 0) {
      flares.t[i] = 0;
      continue;
    }
    flares.life[i] -= dt;
    flares.t[i] = Math.max(0, flares.life[i] / flares.max[i]);
  }
}

// ---------------------------------------------------------------- electric arcs
export type Arc = {
  /** Link index each end is attached to, or -1 for a fixed point. */
  from: number;
  to: number;
  a: Vector3;
  b: Vector3;
  life: number;
  max: number;
  power: number;
};

export const MAX_ARCS = 14;
export const arcs: Arc[] = Array.from({ length: MAX_ARCS }, () => ({
  from: -1,
  to: -1,
  a: new Vector3(),
  b: new Vector3(),
  life: 0,
  max: 1,
  power: 1,
}));
let nextArc = 0;

/** Lightning between two links (indices), or from a fixed point (-1 and `a`) to a link. */
export function emitArc(from: number, to: number, life: number, power: number, a?: Vector3) {
  const arc = arcs[nextArc];
  nextArc = (nextArc + 1) % MAX_ARCS;
  arc.from = from;
  arc.to = to;
  if (a) arc.a.copy(a);
  arc.life = arc.max = life;
  arc.power = power;
}

// ---------------------------------------------------------------- shockwave
/** The refractive ripple: where it started (screen UV), how long ago, and how big. */
export const shock = { x: 0.5, y: 0.5, age: 99, strength: 0 };
export function startShock(uvx: number, uvy: number, strength: number) {
  if (reduceMotion) return;
  // A bigger wave wins over a smaller one still running.
  const running = shock.age < 0.9 ? shock.strength * (1 - shock.age / 0.9) : 0;
  if (strength < running) return;
  Object.assign(shock, { x: uvx, y: uvy, age: 0, strength });
}
