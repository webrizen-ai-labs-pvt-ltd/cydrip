// GPS clean-up for the tracker. Self-contained (no app imports) so it can be tested in plain Node.
//
// Raw phone GPS wobbles by several metres from fix to fix. Summing straight lines between raw fixes
// draws a zig-zag route off the street and adds distance that was never travelled. This module:
//  1. smooths positions with a Kalman filter that trusts each fix in proportion to its reported
//     accuracy, and predicts ahead using the GPS chip's own speed and heading;
//  2. measures distance from the GPS speed (Doppler-based, far steadier than positions) blended with
//     the smoothed track;
//  3. keeps single bad readings out of "max speed" and altitude noise out of "climb";
//  4. copes with vehicles: a fast jump is a glitch only if nothing confirms it (the chip's own speed,
//     or the next fix carrying on the same way), and rough cell-tower fixes are followed at the speed
//     you were last seen moving, so a train ride isn't thrown away when GPS can't get through the roof;
//  5. after the ride, smooths the whole route forwards and backwards (RTS smoother) for a clean line.

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export type Fix = {
  lat: number;
  lon: number;
  /** Reported horizontal accuracy in metres (68% radius). */
  acc: number;
  ts: number;
  /** GPS speed in m/s, when the chip reports one. */
  speed: number | null;
  /** Direction of travel in degrees from north, when reported. */
  heading: number | null;
};

export type Smoothed = { lat: number; lon: number; variance: number; ts: number };

/** A velocity estimate, m/s east and north, and when it was made. */
export type Velocity = { e: number; n: number; ts: number };

/** Faster than any train or car on the ground: a fix implying this is a glitch, whatever confirms it. */
export const HARD_MAX_SPEED = 90; // m/s, 324 km/h

/**
 * One Kalman step. Between fixes the position is predicted along the GPS velocity, and its
 * uncertainty grows with time and speed; each new fix then pulls it in by how much we trust it.
 * `vRecent` is how fast you were last seen moving: without a measured velocity you may have gone
 * that far since the last fix, which keeps a fast train from being pinned to an old position.
 */
export function kalman(prev: Smoothed | null, fix: Fix, vRecent = 0, guess?: Velocity | null): Smoothed {
  const acc = Math.max(fix.acc, 3);
  if (!prev || fix.ts <= prev.ts) return { lat: fix.lat, lon: fix.lon, variance: acc * acc, ts: fix.ts };

  const dt = (fix.ts - prev.ts) / 1000;
  let lat = prev.lat;
  let lon = prev.lon;
  const v = fix.speed ?? 0;
  const known = v > 0.5 && fix.heading != null && fix.heading >= 0;
  // No measured velocity, but a recent estimate of how you were moving: coast along it (dead
  // reckoning), as through a tunnel or inside a train, rather than assuming you stood still.
  const coast = !known && guess != null && fix.ts - guess.ts < 120_000 && Math.hypot(guess.e, guess.n) > 1;
  if (known) {
    const h = rad(fix.heading!);
    lat += (v * dt * Math.cos(h)) / 110540;
    lon += (v * dt * Math.sin(h)) / (111320 * Math.cos(rad(lat)));
  } else if (coast) {
    lat += (guess!.n * dt) / 110540;
    lon += (guess!.e * dt) / (111320 * Math.cos(rad(lat)));
  }
  // Process noise: how far reality may have drifted from the prediction. With a known velocity
  // that's a small random walk; without one you may have travelled anywhere since the last fix,
  // so uncertainty grows with distance you could have covered (~3 m/s), not just with time.
  const q = Math.max(1.5, v * 0.6);
  const roam = Math.max(3, vRecent);
  const variance =
    prev.variance +
    (known
      ? dt * q * q
      : coast
        ? Math.max(dt * q * q, (0.35 * Math.hypot(guess!.e, guess!.n) * dt) ** 2, (3 * dt) ** 2)
        : Math.max(dt * q * q, (roam * dt) ** 2));
  const k = variance / (variance + acc * acc);
  return {
    lat: lat + k * (fix.lat - lat),
    lon: lon + k * (fix.lon - lon),
    variance: (1 - k) * variance,
    ts: fix.ts,
  };
}

/**
 * Distance covered between two smoothed positions. The GPS speed × time is the steadier measure
 * while moving; the smoothed track catches what speed alone misses. Blended, then capped so one
 * can't run away from the other.
 */
export function stepDistance(a: Smoothed, b: Smoothed, speed: number | null): number {
  const dt = (b.ts - a.ts) / 1000;
  const track = distanceM(a.lat, a.lon, b.lat, b.lon);
  if (speed == null || speed < 0 || dt <= 0) return track;
  const doppler = speed * Math.min(dt, 30);
  const blended = 0.65 * doppler + 0.35 * track;
  return Math.min(blended, Math.max(doppler, track) * 1.05);
}

/** Max speed only counts if it held for a few fixes in a row — one glitchy reading can't set it. */
export function sustainedSpeed(recent: number[]): number {
  return recent.length >= 3 ? Math.min(...recent.slice(-3)) : 0;
}

/**
 * Android reports speed 0 (and heading 0) when it simply doesn't know — typically for Wi-Fi or
 * cell-tower fixes while the GPS chip is throttled. Only a positive speed is a real measurement.
 */
export function measuredSpeed(speed: number | null | undefined): number | null {
  return speed != null && speed > 0.3 ? speed : null;
}

export type OdoConfig = {
  movingSpeed: number;
  maxSpeed: number;
  /** Typical speed, used to estimate moving time when sparse fixes can't tell. */
  cruiseSpeed: number;
};

export type OdoState = {
  /** Smoothed position after the last accepted fix. */
  filt: Smoothed | null;
  /** Last position distance was counted up to. */
  anchor: Smoothed | null;
  moving: boolean;
  speed: number;
  /** Speed you were last confirmed moving at, m/s, fading over a minute. Sets what counts as plausible. */
  vRef?: number;
  /** A fix that jumped implausibly far, held until the next one shows whether it was real. */
  pending?: Fix | null;
  /** How you were last seen moving, for coasting through stretches without a measured speed. */
  vel?: Velocity | null;
};

export type OdoStep = {
  state: OdoState;
  /** True if the fix was a glitch and was ignored. */
  rejected: boolean;
  addDistance: number;
  addMovingMs: number;
  /** A speed worth considering for max speed, if any. */
  speedSample: number | null;
};

export const newOdometer = (): OdoState => ({ filt: null, anchor: null, moving: false, speed: 0, vRef: 0, pending: null, vel: null });

const bearingDeg = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};
const turn = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180);

/** Fastest believable speed right now: what the activity can do, or a bit over what you were last doing. */
export const plausibleSpeed = (state: OdoState, cfg: OdoConfig) => Math.max(cfg.maxSpeed * 1.5, (state.vRef ?? 0) * 1.6 + 6);

/**
 * Turns fixes into distance and moving time.
 *
 * With frequent fixes that carry a real GPS speed, distance comes from that speed (steady and
 * precise). Otherwise — sparse or speedless fixes — distance is counted from the last anchor
 * point once you've clearly moved further than the GPS error, so jitter while standing still adds
 * nothing but real travel between sparse fixes is never thrown away.
 */
export function odometer(state: OdoState, fix: Fix, cfg: OdoConfig): OdoStep {
  const speed = measuredSpeed(fix.speed);
  const heading = speed != null ? fix.heading : null;
  const prev = state.filt;
  const none = { addDistance: 0, addMovingMs: 0, speedSample: null };

  // A fix older than one already used arrived late (Android can deliver out of order): skip it.
  // Restarting from it would jump the position back and count that stretch twice.
  if (prev && fix.ts <= prev.ts) return { state, rejected: true, ...none };

  // How fast you were last confirmed moving fades over about a minute without confirmation.
  let vRef = state.vRef ?? 0;
  if (prev) vRef *= Math.exp(-Math.max(0, (fix.ts - prev.ts) / 1000) / 180);
  if (speed != null) vRef = Math.max(vRef, Math.min(speed, HARD_MAX_SPEED));

  if (prev) {
    // A jump faster than seems possible is a glitch unless something confirms it: the GPS chip's own
    // (Doppler) speed agrees, or the next fix carries on the same way at the same pace, as a train does.
    const dt = (fix.ts - prev.ts) / 1000;
    const jump = distanceM(prev.lat, prev.lon, fix.lat, fix.lon);
    const v = jump / dt;
    // The slowest you could have gone, given both positions may be off by their error: a rough
    // cell-tower fix can't prove a glitch, only a precise one can.
    const vMin = Math.max(0, jump - fix.acc - Math.sqrt(prev.variance)) / dt;
    if (vMin > plausibleSpeed({ ...state, vRef }, cfg)) {
      // The chip's speed agrees if travelling at it would land within both positions' error.
      const chip =
        speed != null &&
        speed < HARD_MAX_SPEED &&
        Math.abs(speed * dt - jump) <= fix.acc + Math.sqrt(prev.variance) + Math.max(20, 0.35 * speed * dt);
      const p = state.pending;
      let carriesOn = false;
      if (!chip && p && p.ts < fix.ts && p.ts > prev.ts) {
        const v1 = distanceM(prev.lat, prev.lon, p.lat, p.lon) / ((p.ts - prev.ts) / 1000);
        const v2 = distanceM(p.lat, p.lon, fix.lat, fix.lon) / ((fix.ts - p.ts) / 1000);
        carriesOn =
          v2 < HARD_MAX_SPEED &&
          Math.abs(v2 - v1) < Math.max(5, 0.5 * v1) &&
          turn(bearingDeg(prev, p), bearingDeg(p, fix)) < 60;
        if (carriesOn) vRef = Math.max(vRef, v2);
      }
      if (chip) vRef = Math.max(vRef, speed!);
      if (!chip && !carriesOn) return { state: { ...state, vRef, pending: fix }, rejected: true, ...none };
    }
  }

  const filt = kalman(prev, { ...fix, speed, heading }, vRef, state.vel);
  // Velocity: the chip's when it measured one, else from how far the smoothed position moved.
  let vel = state.vel ?? null;
  if (speed != null && heading != null && heading >= 0) {
    vel = { e: speed * Math.sin(rad(heading)), n: speed * Math.cos(rad(heading)), ts: fix.ts };
  } else if (prev) {
    const span = (filt.ts - prev.ts) / 1000;
    if (span > 0) {
      const e = ((filt.lon - prev.lon) * 111320 * Math.cos(rad(filt.lat))) / span;
      const n = ((filt.lat - prev.lat) * 110540) / span;
      const w = vel && fix.ts - vel.ts < 120_000 ? 0.5 : 1;
      vel = { e: (vel ? vel.e * (1 - w) : 0) + e * w, n: (vel ? vel.n * (1 - w) : 0) + n * w, ts: fix.ts };
    }
  }
  state = { ...state, vRef, pending: null, vel };
  if (!prev) return { state: { ...state, filt, anchor: filt }, rejected: false, ...none };
  const keep = { vRef, pending: null, vel: state.vel };

  const dt = (filt.ts - prev.ts) / 1000;

  // Frequent fixes with a real GPS speed: integrate that speed. If speedless fixes came in between
  // and weren't counted, count from the last counted point so that stretch isn't lost.
  if (speed != null && dt <= 5) {
    const moving = speed >= cfg.movingSpeed;
    const fromAnchor = state.anchor != null && state.anchor.ts < prev.ts && filt.ts - state.anchor.ts <= 30_000;
    // From the anchor the GPS speed only covers the last second (you may have been stopped before),
    // so measure that stretch along the track, and time it at the current speed.
    const step = fromAnchor ? distanceM(state.anchor!.lat, state.anchor!.lon, filt.lat, filt.lon) : stepDistance(prev, filt, speed);
    const ms = fromAnchor ? Math.min((filt.ts - state.anchor!.ts) / 1000, step / Math.max(speed, 0.5)) * 1000 : dt * 1000;
    return {
      state: { ...keep, filt, anchor: filt, moving, speed: moving ? speed : 0 },
      rejected: false,
      addDistance: moving ? step : 0,
      addMovingMs: moving ? ms : 0,
      speedSample: moving ? speed : null,
    };
  }

  // Sparse or speedless fixes: count from the anchor once the move clearly beats the GPS error.
  const anchor = state.anchor ?? prev;
  const d = distanceM(anchor.lat, anchor.lon, filt.lat, filt.lon);
  const span = (filt.ts - anchor.ts) / 1000;
  // Must beat the GPS error with margin, and hold for 5 s, so a lone jittery fix isn't travel.
  // The anchor's own uncertainty counts too: a poor first fix mustn't make good ones look like travel.
  const gate = Math.max(12, 1.5 * fix.acc, 1.5 * Math.sqrt(anchor.variance));
  if (d >= gate && span >= 5) {
    const v = d / span;
    if (v > HARD_MAX_SPEED) {
      // Faster than anything on the ground: move on without counting.
      return { state: { ...keep, filt, anchor: filt, moving: false, speed: 0 }, rejected: false, ...none };
    }
    // Clearly moved: count it. A slow average usually means a stop and then riding on (a red
    // light), so moving time is the distance at a typical speed rather than the whole span.
    const steady = v >= cfg.movingSpeed * 0.6;
    return {
      state: { ...keep, vRef: Math.max(vRef, steady ? v : 0), filt, anchor: filt, moving: true, speed: steady ? v : cfg.cruiseSpeed },
      rejected: false,
      addDistance: d,
      addMovingMs: (steady ? Math.min(span, 120) : Math.min(span, d / cfg.cruiseSpeed)) * 1000,
      speedSample: steady ? v : null,
    };
  }
  // Not clearly moved yet. Keep the anchor; after a minute without progress you've stopped.
  const stopped = span > 60;
  return {
    state: {
      ...keep,
      filt,
      anchor: stopped ? filt : anchor,
      moving: stopped ? false : state.moving,
      speed: stopped ? 0 : state.speed,
    },
    rejected: false,
    ...none,
  };
}

export type Altitude = { smooth: number | null; ref: number | null; gain: number };

/** Climb from smoothed altitude with a 5 m dead band, skipping fixes with poor vertical accuracy. */
export function climb(state: Altitude, altitude: number | null, altAcc: number | null): Altitude {
  if (altitude == null || (altAcc != null && altAcc > 15)) return state;
  const smooth = state.smooth == null ? altitude : state.smooth + (altitude - state.smooth) * 0.2;
  if (state.ref == null) return { smooth, ref: smooth, gain: state.gain };
  if (smooth - state.ref > 5) return { smooth, ref: smooth, gain: state.gain + (smooth - state.ref) };
  if (smooth < state.ref - 5) return { smooth, ref: smooth, gain: state.gain };
  return { ...state, smooth };
}

// ---------------------------------------------------------------- after the ride

export type TrackPoint = { ts: number; lat: number; lon: number; acc: number | null };

/**
 * Smooths a whole route at once: a constant-velocity Kalman filter forwards, then a
 * Rauch–Tung–Striebel pass backwards, so every point is informed by what came before and after it.
 * Each point is trusted by its accuracy (points already snapped to a road pass a small one and barely
 * move). Wobble is ironed out without cutting corners the way a moving average does.
 */
export function smoothRoute(points: TrackPoint[]): { lat: number; lon: number }[] {
  const n = points.length;
  if (n < 3) return points.map((p) => ({ lat: p.lat, lon: p.lon }));
  const lat0 = points[0].lat;
  const lon0 = points[0].lon;
  const kx = 111320 * Math.cos(rad(lat0));
  const ky = 110540;
  // Each axis is filtered on its own: state [position, velocity], 2x2 covariance [a b; b c].
  const axis = (z: number[]) => {
    const xs: number[][] = [];
    const Ps: number[][] = [];
    const xp: number[][] = [];
    const Pp: number[][] = [];
    let x = [z[0], 0];
    let P = [sq(points[0].acc), 0, 25];
    const accel = 1.2; // m/s², how hard a rider can change speed
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        const dt = Math.max(0.05, Math.min(30, (points[i].ts - points[i - 1].ts) / 1000));
        // Predict: x = F x, P = F P F' + Q (white-noise acceleration).
        const q = accel * accel;
        x = [x[0] + dt * x[1], x[1]];
        P = [
          P[0] + 2 * dt * P[1] + dt * dt * P[2] + (q * dt ** 4) / 4,
          P[1] + dt * P[2] + (q * dt ** 3) / 2,
          P[2] + q * dt * dt,
        ];
      }
      xp.push(x);
      Pp.push(P);
      // Update with the measured position.
      const r = sq(points[i].acc);
      const s = P[0] + r;
      const k0 = P[0] / s;
      const k1 = P[1] / s;
      const y = z[i] - x[0];
      x = [x[0] + k0 * y, x[1] + k1 * y];
      P = [(1 - k0) * P[0], (1 - k0) * P[1], P[2] - k1 * P[1]];
      xs.push(x);
      Ps.push(P);
    }
    // Backward pass.
    const out = new Array<number>(n);
    let xsm = xs[n - 1];
    out[n - 1] = xsm[0];
    for (let i = n - 2; i >= 0; i--) {
      const dt = Math.max(0.05, Math.min(30, (points[i + 1].ts - points[i].ts) / 1000));
      const P = Ps[i];
      const Pn = Pp[i + 1];
      // C = P F' Pn^-1
      const pf = [P[0] + dt * P[1], P[1], P[1] + dt * P[2], P[2]]; // P F' as [a b; c d]
      const det = Pn[0] * Pn[2] - Pn[1] * Pn[1] || 1e-9;
      const inv = [Pn[2] / det, -Pn[1] / det, Pn[0] / det];
      const C = [pf[0] * inv[0] + pf[1] * inv[1], pf[0] * inv[1] + pf[1] * inv[2], pf[2] * inv[0] + pf[3] * inv[1], pf[2] * inv[1] + pf[3] * inv[2]];
      const d0 = xsm[0] - xp[i + 1][0];
      const d1 = xsm[1] - xp[i + 1][1];
      xsm = [xs[i][0] + C[0] * d0 + C[1] * d1, xs[i][1] + C[2] * d0 + C[3] * d1];
      out[i] = xsm[0];
    }
    return out;
  };
  const xsOut = axis(points.map((p) => (p.lon - lon0) * kx));
  const ysOut = axis(points.map((p) => (p.lat - lat0) * ky));
  return xsOut.map((x, i) => ({ lat: lat0 + ysOut[i] / ky, lon: lon0 + x / kx }));
}

const sq = (acc: number | null) => {
  const a = Math.max(acc ?? 15, 2);
  return a * a;
};

// ---------------------------------------------------------------- which fixes to use

/** A fix this imprecise is never used: a tower guess from kilometres away. */
export const ROUGH_LIMIT = 1500; // m

/**
 * How imprecise a fix may be and still be used. Normally only reasonable fixes (±75 m), and a good
 * first one (±40 m). But when GPS has gone quiet for 20 s, as inside a train or a metal-roofed bus,
 * rough network fixes are followed instead of nothing, until a good fix comes back.
 */
export function accuracyLimit(o: {
  /** A fix has been used in this recording segment. */
  hasFix: boolean;
  /** Since the last used fix, ms. */
  sinceUsedMs: number;
  /** Accuracy of the last used fix, m. */
  lastAcc: number | null;
  /** Since this recording segment started, ms. */
  sinceStartMs: number;
}): number {
  if (!o.hasFix) return o.sinceStartMs > 30_000 ? 200 : 40;
  const rough = o.sinceUsedMs > 20_000 || (o.lastAcc ?? 0) > 75;
  return rough ? ROUGH_LIMIT : 75;
}
