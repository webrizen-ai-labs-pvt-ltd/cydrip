// Ride recording. The background task below receives GPS fixes from a foreground
// service (the "Recording ride" notification), so it keeps going with the screen
// off or while another app is open. State is persisted after every fix so a ride
// survives the app being restarted.
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import Storage from 'expo-sqlite/kv-store';
import { useSyncExternalStore } from 'react';

import { nightColors } from '@/theme';
import { ACTIVITY, ActivityKind, isKind } from './activity';
import { createRide, deleteRide, finishRide, getPoints, getTrack, insertFix, insertPoint, moveTrack, setPreview } from './db';
import { activityTitle, bearing, estimateCalories, simplifyTrack } from './format';
import {
  accuracyLimit,
  type Altitude,
  climb,
  measuredSpeed,
  newOdometer,
  odometer,
  type OdoState,
  smoothRoute,
  sustainedSpeed,
} from './gpsFilter';
import { getPlan } from './navigate';
import { roadsNear } from './roads';
import { getWeightKg } from './settings';
import { type SnapState, snapToRoads } from './snap';

const RIDE_TASK = 'cydrip-ride-location';
const STATE_KEY = 'cydrip.activeRide';


export type RideStatus = 'recording' | 'paused';

export type ActiveRide = {
  rideId: number;
  kind: ActivityKind;
  status: RideStatus;
  startedAt: number;
  /** Elapsed time banked from earlier recording segments (excludes manual pauses). */
  bankedMs: number;
  segmentStart: number;
  distanceM: number;
  movingMs: number;
  maxSpeed: number;
  elevGain: number;
  speed: number;
  /** Speed averaged over the last ~10 s — steadier, used for running pace. */
  smoothSpeed: number;
  moving: boolean;
  accuracy: number | null;
  /** Direction of travel in degrees from north, when known. */
  heading: number | null;
  /** Last smoothed position (what the map shows and distance is measured from). */
  lastFix: { lat: number; lon: number; ts: number } | null;
  /** Smoothing filter and distance counter; reset at the start of each recording segment. */
  odo: OdoState;
  /** Time of the newest fix received (used or not); null at the start of each segment. */
  heardTs: number | null;
  /** Time with no fix at all for over 10 s, ms. */
  gapMs: number;
  /** Time when fixes came but were too imprecise to use, or only rough ones could be, ms. */
  weakMs: number;
  /** Accuracy of the last fix used, m: after a rough one, rough ones keep being followed. */
  lastAcc?: number | null;
  /** Last few moving speeds, so one glitchy reading can't set max speed. */
  recentSpeeds: number[];
  alt: Altitude;
  /** Recent fixes for the live road view (kept short). */
  trail: [number, number][];
  /** The road the live position is matched to, if any. */
  snap?: SnapState;
  /** Simulated ride for trying the app without riding (dev builds only). */
  demo?: boolean;
};

// ---------- tiny store ----------
let state: ActiveRide | null = null;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

/** Restores an in-progress ride saved before the app was closed. Safe to call many times. */
function loadActiveRide(): Promise<void> {
  loading ??= (async () => {
    try {
      const raw = await Storage.getItem(STATE_KEY);
      if (raw && !state) {
        const r = JSON.parse(raw) as ActiveRide;
        state = {
          ...r,
          heading: r.heading ?? null,
          kind: isKind(r.kind) ? r.kind : 'ride',
          smoothSpeed: r.smoothSpeed ?? 0,
          // Rides saved by older versions: restart the filter from the next fix.
          odo: r.odo ?? newOdometer(),
          lastFix: r.odo ? r.lastFix : null,
          heardTs: r.heardTs ?? null,
          gapMs: r.gapMs ?? (r.odo as { gapMs?: number } | undefined)?.gapMs ?? 0,
          weakMs: r.weakMs ?? 0,
          recentSpeeds: r.recentSpeeds ?? [],
          alt: r.alt ?? { smooth: null, ref: null, gain: r.elevGain ?? 0 },
        };
        listeners.forEach((l) => l());
      }
    } catch (e) {
      console.warn('[cydrip] could not restore ride', e);
    }
  })();
  return loading;
}

// Writes are chained so they land in order even though each one is async.
let persisting = Promise.resolve();

function set(next: ActiveRide | null) {
  state = next;
  const raw = next ? JSON.stringify(next) : null;
  persisting = persisting
    .then(() => (raw ? Storage.setItem(STATE_KEY, raw) : Storage.removeItem(STATE_KEY)))
    .catch((e) => console.warn('[cydrip] could not save ride state', e));
  listeners.forEach((l) => l());
}

export function useActiveRide(): ActiveRide | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

export function elapsedMs(r: ActiveRide, now = Date.now()): number {
  return r.bankedMs + (r.status === 'recording' ? now - r.segmentStart : 0);
}

// ---------- GPS processing ----------
let queue = Promise.resolve();

type Source = 'watch' | 'task' | 'demo';

function handleLocations(locations: Location.LocationObject[], src: Source) {
  const recv = Date.now();
  // Oldest first: a batch can arrive in any order.
  const sorted = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  queue = queue
    .then(async () => {
      await loadActiveRide(); // the task can wake before the app has restored its state
      for (const loc of sorted) await processFix(loc, src, recv);
    })
    .catch((e) => console.warn('[cydrip] fix processing failed', e));
}

async function processFix(loc: Location.LocationObject, src: Source, recv: number) {
  const r = state;
  if (!r) return;
  const { latitude, longitude, altitude, altitudeAccuracy, accuracy, speed: gpsSpeed, heading: gpsHeading } = loc.coords;
  const ts = loc.timestamp;
  // Every fix goes in the GPS log, with what we did with it, so problems can be diagnosed.
  const log = (verdict: string) =>
    insertFix(r.rideId, {
      ts, recv, src, lat: latitude, lon: longitude, acc: accuracy, speed: gpsSpeed, heading: gpsHeading, alt: altitude, verdict,
    }).catch((e) => console.warn('[cydrip] could not log fix', e));
  if (r.status !== 'recording') return log('paused');
  // The same fix arrives twice when both the on-screen and the background feed are running,
  // and a delayed batch can bring fixes older than ones already used.
  if (r.heardTs != null && ts <= r.heardTs) return log(ts === r.heardTs ? 'dup' : 'late');

  const since = r.heardTs != null ? ts - r.heardTs : 0;
  const heard = { heardTs: ts, gapMs: r.gapMs + (since > 10_000 ? since - 1000 : 0) };
  // Warm-up: the first fix of a segment must be reasonable; after that, only drop useless ones,
  // unless GPS has gone quiet (inside a train or bus) and rough fixes are all there is.
  const limit = accuracyLimit({
    hasFix: r.odo.filt != null,
    sinceUsedMs: r.odo.filt ? ts - r.odo.filt.ts : 0,
    lastAcc: r.lastAcc ?? null,
    sinceStartMs: ts - r.segmentStart,
  });
  if (accuracy != null && accuracy > limit) {
    set({ ...r, ...heard, accuracy, weakMs: r.weakMs + Math.min(since, 10_000) });
    return log('weak');
  }

  const cfg = ACTIVITY[r.kind];
  const step = odometer(
    r.odo,
    { lat: latitude, lon: longitude, acc: accuracy ?? 25, ts, speed: gpsSpeed, heading: gpsHeading },
    cfg,
  );
  if (step.rejected) {
    set({ ...r, ...heard });
    return log('jump');
  }
  const rough = accuracy != null && accuracy > 75;
  log(rough ? 'rough' : 'used');
  const odo = step.state;
  const filt = odo.filt!;
  const next: ActiveRide = { ...r, ...heard, accuracy, odo, lastAcc: accuracy };
  if (rough) next.weakMs = r.weakMs + Math.min(since, 10_000);

  next.distanceM += step.addDistance;
  next.movingMs += step.addMovingMs;
  next.moving = odo.moving;
  next.speed = odo.moving ? odo.speed : 0;
  if (step.speedSample != null) {
    next.recentSpeeds = [...r.recentSpeeds, step.speedSample].slice(-5);
    next.maxSpeed = Math.max(r.maxSpeed, sustainedSpeed(next.recentSpeeds));
  } else if (!odo.moving) {
    next.recentSpeeds = [];
  }
  // Heading: the GPS chip's when it measured one, else the direction of the last real move.
  if (measuredSpeed(gpsSpeed) != null && gpsHeading != null && gpsHeading >= 0) next.heading = gpsHeading;
  else if (step.addDistance > 0 && r.lastFix) next.heading = bearing(r.lastFix.lat, r.lastFix.lon, filt.lat, filt.lon);
  const dt = r.odo.filt ? Math.max((ts - r.odo.filt.ts) / 1000, 0.001) : 1;
  const k = Math.min(1, dt / 10);
  next.smoothSpeed = odo.moving ? r.smoothSpeed + (next.speed - r.smoothSpeed) * k : 0;

  next.alt = climb(r.alt, altitude, altitudeAccuracy);
  next.elevGain = next.alt.gain;

  // Put the position on the road you're most likely on, using the roads the map has drawn around you.
  // Distance stays measured from the smoothed fixes; this only changes where the line is drawn.
  const roads = roadsNear(filt.lat, filt.lon);
  const snap = roads.length
    ? snapToRoads(
        { lat: filt.lat, lon: filt.lon, ts, acc: accuracy ?? 25, speed: next.speed, heading: next.heading },
        roads,
        r.snap ?? null,
      )
    : { lat: filt.lat, lon: filt.lon, snapped: false, state: null };
  next.snap = snap.state;

  next.lastFix = { lat: snap.lat, lon: snap.lon, ts };
  if (next.moving || r.trail.length === 0) {
    next.trail = [...r.trail, [snap.lat, snap.lon] as [number, number]].slice(-400);
  }
  set(next);
  await insertPoint(r.rideId, {
    ts, lat: snap.lat, lon: snap.lon, alt: altitude, speed: next.speed, acc: accuracy, snapped: snap.snapped,
  });
}

// Must be defined at module scope; imported from the root layout.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(RIDE_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[cydrip] location task error', error.message);
    return;
  }
  if (data?.locations?.length) handleLocations(data.locations, 'task');
});

// ---------- demo ride (dev only) ----------
let demoTimer: ReturnType<typeof setInterval> | null = null;
let demoT = 0;
const DEMO_ORIGIN = { lat: 12.9716, lon: 77.5946 };
let demoPos = { ...DEMO_ORIGIN, heading: 20 };
/** With a planned route, the demo rides along it; how far along, m. */
let demoAlong = 0;
/** Slowly drifting GPS error, as real GPS has, m east and north. */
let demoErr = { e: 0, n: 0 };

/** The point `m` metres along a polyline, and the direction it runs there. */
function along(shape: [number, number][], m: number) {
  let left = m;
  for (let i = 0; i < shape.length - 1; i++) {
    const [la, lo] = shape[i];
    const [lb, lob] = shape[i + 1];
    const kx = 111320 * Math.cos((la * Math.PI) / 180);
    const seg = Math.hypot((lob - lo) * kx, (lb - la) * 110540);
    if (left <= seg || i === shape.length - 2) {
      const t = seg > 0 ? Math.min(1, left / seg) : 0;
      return { lat: la + (lb - la) * t, lon: lo + (lob - lo) * t, heading: bearing(la, lo, lb, lob) };
    }
    left -= seg;
  }
  return null;
}

function demoFix(ts: number): Location.LocationObject {
  demoT += 1;
  const shape = getPlan()?.route?.shape;
  if (shape && shape.length > 1) {
    // Ride the planned route, with GPS that wanders a few metres either side of it.
    const v = demoT % 150 > 140 ? 0 : 5.5 + 1.2 * Math.sin(demoT / 15);
    demoAlong += v;
    const p = along(shape, demoAlong) ?? { ...demoPos };
    demoErr = { e: demoErr.e * 0.92 + (Math.random() - 0.5) * 2.4, n: demoErr.n * 0.92 + (Math.random() - 0.5) * 2.4 };
    const lat = p.lat + demoErr.n / 110540;
    const lon = p.lon + demoErr.e / (111320 * Math.cos((p.lat * Math.PI) / 180));
    demoPos = { lat, lon, heading: p.heading };
    return {
      timestamp: ts,
      coords: { latitude: lat, longitude: lon, altitude: 900, accuracy: 6, altitudeAccuracy: 3, heading: v > 0 ? p.heading : null, speed: v },
    };
  }
  const run = state?.kind === 'run';
  const stopped = demoT % 150 > 135; // a red light every 2.5 minutes
  const speed = stopped
    ? 0
    : run
      ? 3.1 + 0.35 * Math.sin(demoT / 21) + 0.15 * Math.sin(demoT / 2.3)
      : 6.5 + 1.8 * Math.sin(demoT / 17) + 0.6 * Math.sin(demoT / 3.1);
  demoPos.heading = (demoPos.heading + 6 * Math.sin(demoT / 23) + (demoT % 60 === 0 ? 70 : 0) + 360) % 360;
  const rad = (demoPos.heading * Math.PI) / 180;
  demoPos.lat += (speed * Math.cos(rad)) / 110540;
  demoPos.lon += (speed * Math.sin(rad)) / (111320 * Math.cos((demoPos.lat * Math.PI) / 180));
  return {
    timestamp: ts,
    coords: {
      latitude: demoPos.lat,
      longitude: demoPos.lon,
      altitude: 900 + 12 * Math.sin(demoT / 40),
      accuracy: 4,
      altitudeAccuracy: 3,
      heading: speed > 0 ? demoPos.heading : null,
      speed,
    },
  };
}

function startDemoFeed() {
  stopDemoFeed();
  // Continue from where the ride is (e.g. after an app restart), not from the origin.
  const last = state?.lastFix;
  if (last) demoPos = { lat: last.lat, lon: last.lon, heading: state?.heading ?? demoPos.heading };
  demoTimer = setInterval(() => handleLocations([demoFix(Date.now())], 'demo'), 1000);
}

function stopDemoFeed() {
  if (demoTimer) clearInterval(demoTimer);
  demoTimer = null;
}

/** Starts a simulated ride or run with a few minutes already done, so every screen has data. */
export async function startDemoRide(kind: ActivityKind = 'ride'): Promise<void> {
  const now = Date.now();
  // With a planned route, start at its beginning so the whole way can be watched.
  const history = getPlan()?.route ? 3 : kind === 'run' ? 420 : 240;
  const startedAt = now - history * 1000;
  demoT = 0;
  demoAlong = 0;
  demoErr = { e: 0, n: 0 };
  demoPos = { ...DEMO_ORIGIN, heading: 20 };
  const rideId = await createRide(activityTitle(startedAt, kind), startedAt, kind);
  set(newRide(rideId, startedAt, kind, true));
  handleLocations(
    Array.from({ length: history }, (_, i) => demoFix(startedAt + i * 1000)),
    'demo',
  );
  await queue;
  startDemoFeed();
}

// ---------- controls ----------
function newRide(rideId: number, startedAt: number, kind: ActivityKind, demo = false): ActiveRide {
  return {
    rideId,
    kind,
    status: 'recording',
    startedAt,
    bankedMs: 0,
    segmentStart: startedAt,
    distanceM: 0,
    movingMs: 0,
    maxSpeed: 0,
    elevGain: 0,
    speed: 0,
    smoothSpeed: 0,
    moving: false,
    accuracy: null,
    heading: null,
    lastFix: null,
    odo: newOdometer(),
    heardTs: null,
    gapMs: 0,
    weakMs: 0,
    recentSpeeds: [],
    alt: { smooth: null, ref: null, gain: 0 },
    trail: [],
    demo,
  };
}

// While CyDrip is on screen, fixes also come straight from the GPS callback. The background task
// delivers each fix through Android's job scheduler, which some phones (MIUI especially) delay,
// batch or drop; the direct feed doesn't go through it. Duplicates are skipped by timestamp.
let watch: Location.LocationSubscription | null = null;

async function startWatch() {
  if (watch || state?.demo) return;
  try {
    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      (loc) => handleLocations([loc], 'watch'),
    );
    if (watch || state?.status !== 'recording') sub.remove();
    else watch = sub;
  } catch (e) {
    console.warn('[cydrip] could not start the on-screen GPS feed', e);
  }
}

function stopWatch() {
  watch?.remove();
  watch = null;
}

async function startUpdates() {
  if (state?.demo) return startDemoFeed();
  await startWatch();
  if (await Location.hasStartedLocationUpdatesAsync(RIDE_TASK)) return;
  await Location.startLocationUpdatesAsync(RIDE_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 1000,
    distanceInterval: 0,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: ACTIVITY[state?.kind ?? 'ride'].notificationTitle,
      notificationBody: 'Tap to open CyDrip.',
      notificationColor: nightColors.accent,
      killServiceOnDestroy: false,
    },
  });
}

async function stopUpdates() {
  stopDemoFeed();
  stopWatch();
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RIDE_TASK)) {
      await Location.stopLocationUpdatesAsync(RIDE_TASK);
    }
  } catch (e) {
    console.warn('[cydrip] could not stop location updates', e);
  }
}

export type PermissionResult = 'granted' | 'denied' | 'services-off';

export async function ensureLocationPermission(): Promise<PermissionResult> {
  if (!(await Location.hasServicesEnabledAsync())) return 'services-off';
  const fg = await Location.requestForegroundPermissionsAsync();
  return fg.granted ? 'granted' : 'denied';
}

export async function startRide(kind: ActivityKind): Promise<void> {
  const now = Date.now();
  const rideId = await createRide(activityTitle(now, kind), now, kind);
  set(newRide(rideId, now, kind));
  try {
    await startUpdates();
  } catch (e) {
    await deleteRide(rideId);
    set(null);
    throw e;
  }
}

export async function pauseRide(): Promise<void> {
  const r = state;
  if (!r || r.status !== 'recording') return;
  await stopUpdates();
  set({ ...r, status: 'paused', bankedMs: elapsedMs(r), speed: 0, smoothSpeed: 0, moving: false });
}

export async function resumeRide(): Promise<void> {
  const r = state;
  if (!r || r.status !== 'paused') return;
  // Drop the last fix so the gap while paused isn't counted as a straight-line ride.
  // Restart the filter but keep the count of time the phone throttled GPS.
  set({
    ...r,
    status: 'recording',
    segmentStart: Date.now(),
    lastFix: null,
    odo: newOdometer(),
    heardTs: null,
    lastAcc: null,
    snap: null,
    recentSpeeds: [],
  });
  await startUpdates();
}

/** After an app restart: make sure a "recording" ride really has GPS running. */
export async function reconcileRide(): Promise<void> {
  await loadActiveRide();
  const r = state;
  if (r?.status === 'recording') {
    try {
      await startUpdates();
    } catch {
      set({ ...r, status: 'paused', bankedMs: elapsedMs(r) });
    }
  }
}

export async function finishActiveRide(save: boolean): Promise<number | null> {
  const r = state;
  if (!r) return null;
  await stopUpdates();
  await queue;
  const final = state ?? r;
  set(null);
  if (!save) {
    await deleteRide(final.rideId);
    return null;
  }
  const weight = getWeightKg();
  await finishRide(final.rideId, {
    ended_at: Date.now(),
    distance_m: final.distanceM,
    moving_ms: Math.round(final.movingMs),
    elapsed_ms: Math.round(elapsedMs(final)),
    max_speed: Math.max(final.maxSpeed, final.movingMs > 0 ? final.distanceM / (final.movingMs / 1000) : 0),
    elev_gain: final.elevGain,
    calories: estimateCalories(final.kind, final.distanceM, final.movingMs, weight),
    gap_ms: Math.round(final.gapMs),
    weak_ms: Math.round(final.weakMs),
  });
  // Iron the wobble out of the saved route now that the whole of it is known.
  try {
    const track = await getTrack(final.rideId);
    const smooth = smoothRoute(track.map((p) => ({ ...p, acc: p.snapped ? 2 : p.acc })));
    await moveTrack(final.rideId, track.map((p, i) => ({ ts: p.ts, ...smooth[i] })));
  } catch (e) {
    console.warn('[cydrip] could not smooth the route', e);
  }
  const pts = await getPoints(final.rideId);
  await setPreview(final.rideId, simplifyTrack(pts.map((p) => [p.lat, p.lon])));
  return final.rideId;
}
