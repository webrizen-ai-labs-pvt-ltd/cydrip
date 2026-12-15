// Runs the camera director (director.ts) for a map: the camera for this fix, plus what to draw for
// navigation (the route still ahead and the next turn on the road). The director's framing changes
// gradually with distance, and the map glides to each new camera over a second, so there is nothing
// to smooth here. Shared by the phone and web maps.
import { useMemo } from 'react';

import { roadsNear, roadsVersion } from '@/lib/roads';
import type { Route, Turn } from '@/lib/route';
import { ahead as aheadOf, type Confusion, confusion, directShot, type Shot, turnMarks } from './director';
import type { Track } from './style';

/** Where you are on a planned route, for the camera and the turn marks. */
export type MapNav = {
  route: Route;
  along: number;
  next: Turn | null;
  toNext: number;
  offRoute: boolean;
};

// How easy each turn is to get wrong, worked out again when more roads around it have arrived.
const scores = new WeakMap<Turn, Confusion & { v: number }>();

function scoreOf(route: Route, turn: Turn | null, live: boolean): number {
  if (!turn) return 0;
  const had = scores.get(turn);
  const v = roadsVersion();
  if (had && (had.v === v || !live)) return had.score;
  const at = route.shape[turn.at];
  const c = confusion(route, turn, roadsNear(at[0], at[1], 60));
  scores.set(turn, { ...c, v });
  return c.score;
}

export function useDirector({
  follow,
  nav,
  height,
  active,
}: {
  follow: { lat: number; lon: number; heading: number | null; speed?: number } | null | undefined;
  nav: MapNav | null | undefined;
  height: number;
  /** Chasing you (not framing a whole route). */
  active: boolean;
}): { shot: Shot | null; marks: GeoJSON.FeatureCollection | null; ahead: Track | null } {
  const lat = follow?.lat;
  const heading = follow?.heading ?? null;
  const speed = follow?.speed ?? 0;
  const guiding = nav != null && !nav.offRoute;
  const next = guiding ? nav.next : null;
  const route = nav?.route ?? null;

  const score = route && next ? scoreOf(route, next, nav!.toNext > 25) : 0;

  const shot = useMemo(() => {
    if (!active || lat == null || !height) return null;
    let prev: Turn | null = null;
    if (route && guiding) {
      const i = next ? route.turns.indexOf(next) : route.turns.length;
      prev = route.turns[i - 1] ?? null;
    }
    return directShot({
      lat,
      heading,
      speed,
      height,
      nav:
        route && guiding
          ? {
              route,
              along: nav!.along,
              next,
              toNext: nav!.toNext,
              prev,
              prevScore: prev ? (scores.get(prev)?.score ?? 0) : 0,
              score,
            }
          : null,
    });
    // One new camera per fix: `follow` and `nav` change together each fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, lat, follow?.lon, heading, speed, height, route, next, nav?.along, guiding, score]);

  const showTurn = shot?.showTurn ?? false;
  // Rounded so a score that moves a hair doesn't redraw the marks.
  const tenths = Math.round(score * 10);
  const marks = useMemo(
    () =>
      route && next && showTurn && next.type !== 4 && next.type !== 5 && next.type !== 6
        ? turnMarks(route, next, tenths / 10)
        : null,
    [route, next, showTurn, tenths],
  );

  const along = nav?.along;
  const ahead = useMemo(() => {
    if (!route) return null;
    return aheadOf(route, along ?? 0).map(([la, lo]) => [la, lo] as [number, number]);
  }, [route, along]);

  return { shot, marks, ahead };
}

/** Metres per screen point at a zoom, for drawing real distances (GPS uncertainty) on screen. */
export const metresPerPoint = (lat: number, zoom: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
