// Turn-by-turn guidance during a ride or run.
//
//  - NavCard floats over the top of the map: the next turn as a big arrow on a teal tile, how far to it
//    and the street, with a bar that fills as you close in, plus the turn after it when it comes soon.
//  - NavFooter floats over the bottom of the map: time and distance left and when you'll get there.
//  - useVoiceGuide speaks each turn twice (ahead of time, then at the turn) with a buzz at the turn,
//    tells you when you're off route and when you've arrived.
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { clearPlan, type Plan, planRoute } from '@/lib/navigate';
import { type Progress, progress, type Route, type Turn } from '@/lib/route';
import { setVoice, useVoice } from '@/lib/settings';
import type { ActiveRide } from '@/lib/tracker';
import { colors, fonts, radius, scheme, space, themed } from '@/theme';
import { SpeakerIcon } from './Icons';
import { TurnArrow } from './TurnArrow';

// Off the route by more than this for a few seconds means you've taken another way: re-plan.
const OFF_ROUTE_M = 40;
const OFF_ROUTE_FOR_MS = 8000;
const REROUTE_EVERY_MS = 30_000;

// The segment you were last on, per route, so progress searches near there first.
const lastIndex = new WeakMap<Route, number>();

export type Guidance = Progress & {
  offRoute: boolean;
  /** The turn after the next one, when it follows within 150 m. */
  then: Turn | null;
  /** Seconds to the destination at your current pace (or the planned one while you're slow). */
  etaS: number;
};

/** Where you are on the planned route, re-planning when you leave it. */
export function useGuidance(ride: ActiveRide, plan: Plan | null): Guidance | null {
  const route = plan?.route ?? null;
  const pos = ride.lastFix;
  const offSince = useRef<number | null>(null);
  const lastReroute = useRef(0);

  const prog = useMemo(() => {
    if (!route || !pos) return null;
    return progress(route, [pos.lat, pos.lon], lastIndex.get(route) ?? null);
  }, [route, pos]);

  const limit = Math.max(OFF_ROUTE_M, (ride.accuracy ?? 0) * 1.5);
  const off = prog != null && !prog.arrived && prog.off > limit;

  useEffect(() => {
    if (route && prog) lastIndex.set(route, prog.index);
    if (!plan || !pos || !prog) return;
    if (!off || ride.status !== 'recording') {
      offSince.current = null;
      return;
    }
    const now = pos.ts;
    offSince.current ??= now;
    if (
      plan.status === 'ready' &&
      now - offSince.current > OFF_ROUTE_FOR_MS &&
      Date.now() - lastReroute.current > REROUTE_EVERY_MS
    ) {
      lastReroute.current = Date.now();
      offSince.current = null;
      planRoute(plan.place, [pos.lat, pos.lon], ride.kind);
    }
  }, [prog, off, plan, pos, route, ride.status, ride.kind]);

  if (!prog || !route) return null;
  let then: Turn | null = null;
  if (prog.next) {
    const i = route.turns.indexOf(prog.next);
    const after = route.turns[i + 1];
    if (after && route.cum[after.at] - route.cum[prog.next.at] < 150) then = after;
  }
  // Your pace once you're moving properly; before that, the pace the route was planned at.
  const planned = route.timeS > 0 ? route.lengthM / route.timeS : 4;
  const v = ride.smoothSpeed > 1.5 ? ride.smoothSpeed : ride.speed > 1.5 ? ride.speed : planned;
  return { ...prog, offRoute: off, then, etaS: prog.remaining / v };
}

/** "350 m", "1.2 km": rounded the way you'd say it. */
export function fmtTo(m: number): { value: string; unit: string } {
  if (m < 1000) return { value: String(m < 100 ? Math.max(0, Math.round(m / 5) * 5) : Math.round(m / 10) * 10), unit: 'm' };
  return { value: (m / 1000).toFixed(1), unit: 'km' };
}

const spoken = (m: number) => {
  const t = fmtTo(m);
  return t.unit === 'm' ? `${t.value} metres` : `${t.value} kilometres`;
};

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Speaks the route: each turn once well ahead ("In 200 metres, turn right onto MG Road") and once at
 * it ("Turn right onto MG Road"), with a buzz at the turn so you feel it even without sound. Also says
 * when you're off route and when you've arrived. Speaking ahead depends on your speed, so faster
 * riders hear it sooner.
 */
export function useVoiceGuide(g: Guidance | null, plan: Plan | null, ride: ActiveRide) {
  const voice = useVoice();
  const said = useRef(new Map<Turn, Set<'ahead' | 'now'>>());
  const flags = useRef({ off: false, arrived: false });
  const recording = ride.status === 'recording';

  useEffect(() => {
    if (!g || !plan || !recording) return;
    const say = (text: string) => {
      if (voice) Speech.speak(text, { rate: 1.0 });
    };
    if (g.arrived) {
      if (!flags.current.arrived) {
        flags.current.arrived = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        say(`You have arrived at ${plan.place.name}.`);
      }
      return;
    }
    flags.current.arrived = false;
    if (g.offRoute) {
      if (!flags.current.off) {
        flags.current.off = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        say('Off route. Finding a new way.');
      }
      return;
    }
    flags.current.off = false;
    const t = g.next;
    if (!t) return;
    const done = said.current.get(t) ?? new Set();
    said.current.set(t, done);
    const v = Math.max(ride.speed, 2);
    const instruction = t.instruction.replace(/\.$/, '');
    if (!done.has('now') && g.toNext <= Math.max(30, v * 4)) {
      done.add('ahead').add('now');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      say(instruction + (g.then ? `, then ${lower(g.then.instruction.replace(/\.$/, ''))}` : ''));
    } else if (!done.has('ahead') && g.toNext <= Math.max(150, v * 15) && g.toNext > Math.max(60, v * 7)) {
      done.add('ahead');
      say(`In ${spoken(g.toNext)}, ${lower(instruction)}.`);
    }
  }, [g, plan, recording, voice, ride.speed]);

  // A new route (after re-planning) starts with a clean slate.
  useEffect(() => {
    said.current = new Map();
  }, [plan?.route]);

  useEffect(() => () => void Speech.stop(), []);
}

/** The next turn, floating over the top of the map. */
export function NavCard({ g, plan }: { g: Guidance | null; plan: Plan }) {
  const voice = useVoice();
  let icon = 8; // straight on
  let big: { value: string; unit: string } | null = null;
  let line = '';
  let tile = colors.accent;
  if (!plan.route) {
    line = plan.status === 'error' ? plan.error ?? 'No route.' : 'Finding the way…';
  } else if (!g) {
    line = 'Waiting for GPS…';
  } else if (g.arrived) {
    icon = 4;
    big = { value: 'Arrived', unit: '' };
    line = plan.place.name;
  } else if (g.offRoute) {
    tile = colors.amber;
    big = { value: 'Off route', unit: '' };
    line = plan.status === 'routing' ? 'Finding a new way…' : 'Head back to the planned line';
  } else if (g.next) {
    icon = g.next.type;
    big = fmtTo(g.toNext);
    line = g.next.street ?? g.next.instruction.replace(/\.$/, '');
  }
  // The bar fills over the last 300 m before the turn.
  const near = g?.next && !g.offRoute && !g.arrived ? Math.max(0, Math.min(1, 1 - g.toNext / 300)) : 0;

  return (
    <View pointerEvents="box-none" style={s.cardWrap}>
      <View style={s.card} accessibilityLiveRegion="polite">
        <View style={s.row}>
          <View style={[s.tile, { backgroundColor: tile }]}>
            <TurnArrow type={icon} size={40} color={colors.onAccent} />
          </View>
          <View style={{ flex: 1 }}>
            {big ? (
              <Text style={s.big} numberOfLines={1}>
                {big.value}
                {big.unit ? <Text style={s.bigUnit}> {big.unit}</Text> : null}
              </Text>
            ) : null}
            <Text style={[s.street, !big && s.streetOnly]} numberOfLines={big ? 1 : 2}>
              {line}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={voice ? 'Mute spoken directions' : 'Speak directions'}
            hitSlop={10}
            onPress={() => {
              if (voice) Speech.stop();
              setVoice(!voice);
            }}
            style={({ pressed }) => [s.mute, { opacity: pressed ? 0.6 : 1 }]}
          >
            <SpeakerIcon size={20} color={cardText()} muted={!voice} />
          </Pressable>
        </View>
        <View style={s.track}>
          <View style={[s.fill, { width: `${near * 100}%` }]} />
        </View>
      </View>
      {g?.then && !g.offRoute ? (
        <View style={s.then}>
          <Text style={s.thenText}>Then</Text>
          <TurnArrow type={g.then.type} size={18} color={cardText()} />
        </View>
      ) : null}
    </View>
  );
}

/** Time and distance left, when you'll get there, and a button to end the route. */
export function NavFooter({ g, plan, now, bottom = 0 }: { g: Guidance | null; plan: Plan; now: number; bottom?: number }) {
  if (!g || !plan.route) return null;
  const left = fmtTo(g.remaining);
  const mins = Math.max(1, Math.round(g.etaS / 60));
  const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  const at = new Date(now + g.etaS * 1000);
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return (
    <View pointerEvents="box-none" style={[s.footWrap, { bottom: space.sm + bottom }]}>
      <View style={s.foot}>
        <View style={{ flex: 1 }}>
          <Text style={s.footBig}>{g.arrived ? 'You made it' : time}</Text>
          <Text style={s.footSmall}>{g.arrived ? plan.place.name : `${left.value} ${left.unit} · arrive ${clock}`}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={g.arrived ? 'Done with route' : 'End route'}
          onPress={clearPlan}
          hitSlop={8}
          style={({ pressed }) => [s.end, g.arrived && s.done, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[s.endText, g.arrived && { color: colors.onAccent }]}>{g.arrived ? 'Done' : 'End'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// The turn card is dark by day and raised by night, so it stands out from the map either way.
const cardBg = () => (scheme() === 'light' ? colors.paper : colors.asphalt);
const cardText = () => (scheme() === 'light' ? colors.ink : colors.paper);
const cardSoft = () => (scheme() === 'light' ? 'rgba(244,246,250,0.72)' : colors.fog);

const s = themed(() => ({
  cardWrap: { position: 'absolute', top: space.sm, left: space.sm, right: space.sm, gap: 6, alignItems: 'flex-start' },
  card: {
    alignSelf: 'stretch',
    backgroundColor: cardBg(),
    borderRadius: radius.lg,
    padding: space.sm + 4,
    paddingBottom: space.sm + 6,
    gap: space.sm + 2,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  tile: { width: 58, height: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  big: { color: cardText(), fontFamily: fonts.numBold, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  bigUnit: { color: cardSoft(), fontFamily: fonts.numMedium, fontSize: 18 },
  street: { color: cardSoft(), fontFamily: fonts.bodySemi, fontSize: 15 },
  streetOnly: { color: cardText(), fontSize: 17 },
  mute: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: scheme() === 'light' ? 'rgba(244,246,250,0.18)' : colors.surface2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  then: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: cardBg(),
  },
  thenText: { color: cardText(), fontFamily: fonts.bodySemi, fontSize: 13 },
  footWrap: { position: 'absolute', left: space.sm, right: space.sm, bottom: space.sm },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingLeft: space.md,
    paddingRight: 8,
    paddingVertical: 8,
    borderRadius: radius.lg,
    backgroundColor: colors.asphalt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.kerb,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  footBig: { color: colors.paper, fontFamily: fonts.numBold, fontSize: 20, letterSpacing: -0.4 },
  footSmall: { color: colors.fog, fontFamily: fonts.bodyMedium, fontSize: 13 },
  end: { paddingHorizontal: 18, height: 40, borderRadius: radius.pill, backgroundColor: colors.rec + '1F', justifyContent: 'center' },
  done: { backgroundColor: colors.accent },
  endText: { color: colors.rec, fontFamily: fonts.bodySemi, fontSize: 15 },
}));
