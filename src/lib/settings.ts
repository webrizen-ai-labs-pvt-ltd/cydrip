import Storage from 'expo-sqlite/kv-store';
import { useSyncExternalStore } from 'react';

import { ActivityKind, isKind } from './activity';

const WEIGHT_KEY = 'cydrip.weightKg';
const VIEW_KEY = 'cydrip.viewMode';
const KIND_KEY = 'cydrip.lastKind';
const VOICE_KEY = 'cydrip.voice';
const DEFAULT_WEIGHT = 70;

/** "map" = 3D street map (needs data), "simple" = the grid road view (works offline). */
export type ViewMode = 'map' | 'simple';

let weightKg = DEFAULT_WEIGHT;
let viewMode: ViewMode = 'map';
let lastKind: ActivityKind = 'ride';
let voice = true;
const listeners = new Set<() => void>();

/** Loads saved settings into memory. Called once at startup, before screens render. */
export async function loadSettings(): Promise<void> {
  const [w, v, k, vo] = await Promise.all([
    Storage.getItem(WEIGHT_KEY),
    Storage.getItem(VIEW_KEY),
    Storage.getItem(KIND_KEY),
    Storage.getItem(VOICE_KEY),
  ]);
  voice = vo !== 'off';
  if (isKind(k)) lastKind = k;
  const n = Number(w);
  if (n > 20 && n < 300) weightKg = n;
  if (v === 'map' || v === 'simple') viewMode = v;
}

const save = (key: string, value: string) =>
  Storage.setItem(key, value).catch((e) => console.warn('[cydrip] could not save setting', key, e));

export function getWeightKg(): number {
  return weightKg;
}

export function setWeightKg(kg: number): void {
  weightKg = kg;
  save(WEIGHT_KEY, String(kg));
}

export function setViewMode(mode: ViewMode): void {
  viewMode = mode;
  save(VIEW_KEY, mode);
  listeners.forEach((l) => l());
}

export function useViewMode(): ViewMode {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => viewMode,
  );
}

/** The activity type picked last time, so the start screen remembers ride vs run. */
export function getLastKind(): ActivityKind {
  return lastKind;
}

export function setLastKind(kind: ActivityKind): void {
  lastKind = kind;
  save(KIND_KEY, kind);
}

/** Spoken turn-by-turn prompts while following a route. On unless turned off. */
export function setVoice(on: boolean): void {
  voice = on;
  save(VOICE_KEY, on ? 'on' : 'off');
  listeners.forEach((l) => l());
}

export function useVoice(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => voice,
  );
}
