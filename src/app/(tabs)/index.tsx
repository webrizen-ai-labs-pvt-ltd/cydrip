import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NavCard, NavFooter, useGuidance, useVoiceGuide } from '@/components/Guidance';
import { CloseIcon, PauseIcon, PlayIcon, SearchIcon } from '@/components/Icons';
import { Lockup } from '@/components/Mark';
import { RideScene } from '@/components/RideScene';
import { Button, Card, HoldButton, Segmented, TweenNumber } from '@/components/ui';
import { ACTIVITY, ActivityKind } from '@/lib/activity';
import { listRides } from '@/lib/db';
import { avgSpeed, estimateCalories, fmtDuration, fmtDurationShort, fmtKm, fmtPace, fmtSpeed } from '@/lib/format';
import { clearPlan, type Plan, planRoute, usePlan } from '@/lib/navigate';
import { getLastKind, getWeightKg, setLastKind } from '@/lib/settings';
import {
  ActiveRide,
  elapsedMs,
  ensureLocationPermission,
  finishActiveRide,
  pauseRide,
  resumeRide,
  startDemoRide,
  startRide,
  useActiveRide,
} from '@/lib/tracker';
import { startOfWeek } from '@/lib/week';
import { colors, fonts, radius, space, themed, type } from '@/theme';

const KEEP_AWAKE_TAG = 'cydrip-ride';

export default function RideScreen() {
  const ride = useActiveRide();
  const riding = ride != null;
  // Screen stays on for the handlebar mount. Runs don't: the phone is in a pocket, recording carries on.
  const keepAwake = ride != null && ACTIVITY[ride.kind].keepAwake;

  useEffect(() => {
    if (!keepAwake) return;
    // Best effort: some browsers refuse a wake lock, and then there's nothing to release either.
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [keepAwake]);

  return (
    <SafeAreaView style={s.screen} edges={['top', 'left', 'right', ...(riding ? (['bottom'] as const) : [])]}>
      {ride ? <Dashboard ride={ride} /> : <Idle />}
    </SafeAreaView>
  );
}

// ---------- before a ride ----------
function useWeekSummary() {
  const [week, setWeek] = useState({ km: 0, rides: 0, runs: 0, ms: 0 });
  useFocusEffect(
    useCallback(() => {
      const from = startOfWeek(Date.now());
      listRides().then((all) => {
        const mine = all.filter((r) => r.started_at >= from);
        setWeek({
          km: mine.reduce((a, r) => a + r.distance_m, 0),
          rides: mine.filter((r) => r.kind === 'ride').length,
          runs: mine.filter((r) => r.kind === 'run').length,
          ms: mine.reduce((a, r) => a + r.moving_ms, 0),
        });
      });
    }, []),
  );
  return week;
}

function Idle() {
  const gps = useGpsPreview();
  const week = useWeekSummary();
  const { height } = useWindowDimensions();
  const [starting, setStarting] = useState(false);
  const [kind, setKind] = useState<ActivityKind>(getLastKind);
  const noun = kind === 'run' ? 'run' : 'ride';
  const plan = usePlan();

  // Switching ride / run re-plans the route: bikes and feet are allowed on different roads.
  const fixLat = gps.fix?.lat;
  const fixLon = gps.fix?.lon;
  useEffect(() => {
    if (plan && plan.kind !== kind && plan.status !== 'routing' && fixLat != null && fixLon != null) {
      planRoute(plan.place, [fixLat, fixLon], kind);
    }
  }, [plan, kind, fixLat, fixLon]);

  function pick(k: ActivityKind) {
    setKind(k);
    setLastKind(k);
  }

  async function onStart() {
    if (starting) return;
    setStarting(true);
    try {
      const perm = await ensureLocationPermission();
      if (perm === 'services-off') {
        Alert.alert('Location is off', `Turn on location in quick settings, then tap Start ${noun} again.`);
        return;
      }
      if (perm === 'denied') {
        Alert.alert('CyDrip needs your location', 'Allow location while using the app to record rides and runs.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings() },
        ]);
        return;
      }
      await startRide(kind);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Alert.alert("Couldn't start recording", String(e instanceof Error ? e.message : e));
    } finally {
      setStarting(false);
    }
  }

  const parts = [
    week.rides ? `${week.rides} ${week.rides === 1 ? 'ride' : 'rides'}` : null,
    week.runs ? `${week.runs} ${week.runs === 1 ? 'run' : 'runs'}` : null,
  ].filter(Boolean);
  const weekLine = parts.length
    ? `${parts.join(', ')} · ${fmtDurationShort(week.ms)} moving`
    : 'Nothing recorded yet this week';

  return (
    <ScrollView contentContainerStyle={s.idle} showsVerticalScrollIndicator={false}>
      <View style={s.idleHeader}>
        <Lockup />
        <GpsChip accuracy={gps.accuracy} />
      </View>

      <Card pad={false} style={{ ...s.mapCard, height: Math.max(220, height * 0.36) }}>
        <RideScene
          trail={[]}
          position={gps.fix}
          heading={gps.fix?.heading ?? null}
          distanceM={0}
          plan={plan?.route?.shape}
          overview
        />
      </Card>

      <Card style={s.weekCard}>
        <Text style={s.kicker}>This week</Text>
        <View style={s.bigRow}>
          <Text style={s.bigNum}>{fmtKm(week.km, 1)}</Text>
          <Text style={s.bigUnit}>km</Text>
        </View>
        <Text style={s.soft}>{weekLine}</Text>
      </Card>

      <WhereTo plan={plan} kind={kind} />

      <Segmented
        options={[
          { value: 'ride', label: 'Ride' },
          { value: 'run', label: 'Run' },
        ]}
        value={kind}
        onChange={pick}
      />
      <Button
        title={starting ? 'Starting…' : `Start ${noun}`}
        onPress={onStart}
        disabled={starting}
        icon={<PlayIcon size={18} color={colors.onAccent} />}
      />
      {__DEV__ ? (
        <Pressable onPress={() => startDemoRide(kind)} hitSlop={8} style={{ alignSelf: 'center' }}>
          <Text style={s.link}>Try a demo {noun}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/** "Where to?" before a ride; once picked, the destination with its distance and time. */
function WhereTo({ plan, kind }: { plan: Plan | null; kind: ActivityKind }) {
  const open = () => router.push({ pathname: '/destination', params: { kind } });
  if (!plan) {
    return (
      <Pressable accessibilityRole="button" onPress={open} style={({ pressed }) => [s.whereTo, { opacity: pressed ? 0.75 : 1 }]}>
        <SearchIcon size={20} color={colors.fog} />
        <Text style={s.whereToText}>Where to?</Text>
      </Pressable>
    );
  }
  const r = plan.route;
  const by = kind === 'run' ? 'on foot' : 'by bike';
  const sub =
    plan.status === 'routing'
      ? 'Finding the way…'
      : plan.status === 'error'
        ? plan.error ?? 'No route.'
        : r
          ? `${fmtKm(r.lengthM, 1)} km · about ${fmtDurationShort(r.timeS * 1000)} ${by}`
          : '';
  return (
    <View style={s.whereTo}>
      <View style={s.destDot} />
      <Pressable accessibilityRole="button" accessibilityHint="Change destination" onPress={open} style={{ flex: 1 }}>
        <Text style={s.destName} numberOfLines={1}>
          {plan.place.name}
        </Text>
        <Text style={[s.soft, { fontSize: 13 }, plan.status === 'error' && { color: colors.amber }]} numberOfLines={1}>
          {sub}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Clear route" onPress={clearPlan} hitSlop={12}>
        <CloseIcon size={20} color={colors.fog} />
      </Pressable>
    </View>
  );
}

type GpsPreview = {
  accuracy: number | null | 'off';
  fix: { lat: number; lon: number; heading: number | null } | null;
};

/** GPS signal and position before a ride, only if location was already allowed (never prompts on launch). */
function useGpsPreview(): GpsPreview {
  const [gps, setGps] = useState<GpsPreview>({ accuracy: null, fix: null });
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const p = await Location.getForegroundPermissionsAsync();
        if (!p.granted || cancelled) return setGps({ accuracy: 'off', fix: null });
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000 },
          (l) =>
            setGps({
              accuracy: l.coords.accuracy,
              fix: {
                lat: l.coords.latitude,
                lon: l.coords.longitude,
                heading: l.coords.heading != null && l.coords.heading >= 0 ? l.coords.heading : null,
              },
            }),
        );
        if (cancelled) sub.remove();
      } catch {
        setGps({ accuracy: 'off', fix: null });
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);
  return gps;
}

function GpsChip({ accuracy }: { accuracy: number | null | 'off' }) {
  let text = 'Finding GPS';
  let color = colors.amber;
  if (accuracy === 'off') {
    text = 'GPS on start';
    color = colors.fog;
  } else if (accuracy != null) {
    const good = accuracy <= 15;
    text = `GPS ±${Math.round(accuracy)} m`;
    color = good ? colors.accent : colors.amber;
  }
  return (
    <View style={s.chip} accessibilityLabel={accuracy === 'off' ? 'Location is asked for when you start' : text}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Text style={s.chipText}>{text}</Text>
    </View>
  );
}

// ---------- during a ride ----------
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function Dashboard({ ride }: { ride: ActiveRide }) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const recording = ride.status === 'recording';
  const now = useNow(true);
  const elapsed = elapsedMs(ride, now);
  const run = ride.kind === 'run';
  const noun = run ? 'run' : 'ride';
  const avg = avgSpeed(ride.distanceM, ride.movingMs);
  const kcal = estimateCalories(ride.kind, ride.distanceM, ride.movingMs, getWeightKg());
  const plan = usePlan();
  const g = useGuidance(ride, plan);
  useVoiceGuide(g, plan, ride);
  const route = plan?.route ?? null;
  const nav = useMemo(
    () => (g && route ? { route, along: g.along, next: g.next, toNext: g.toNext, offRoute: g.offRoute } : null),
    [g, route],
  );

  async function onPauseResume() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      if (recording) await pauseRide();
      else await resumeRide();
    } catch (e) {
      Alert.alert("Couldn't resume GPS", String(e instanceof Error ? e.message : e));
    }
  }

  async function save() {
    clearPlan();
    const id = await finishActiveRide(true);
    // Straight to the snap card; it continues to the activity page.
    if (id != null) router.push({ pathname: '/snap/[id]', params: { id: String(id), fresh: '1' } });
  }

  function onFinish() {
    if (ride.distanceM < 50) {
      Alert.alert(`Discard this ${noun}?`, 'It is shorter than 50 m.', [
        { text: run ? 'Keep running' : 'Keep riding', style: 'cancel' },
        { text: 'Save anyway', onPress: save },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            clearPlan();
            finishActiveRide(false);
          },
        },
      ]);
      return;
    }
    save();
  }

  const state = !recording ? 'Paused' : ride.moving ? 'Recording' : 'Stopped · timer on hold';
  // No fix at all for a while: no signal, or the phone is holding GPS back to save battery.
  const gpsPaused = recording && !ride.demo && ride.heardTs != null && now - ride.heardTs > 15000;
  const gpsWeak = recording && ride.accuracy != null && ride.accuracy > 20;
  const gpsText = ride.demo
    ? 'Demo'
    : gpsPaused
      ? 'No GPS fix'
      : ride.accuracy != null
        ? ride.accuracy > 75
          ? 'Rough GPS'
          : `GPS ±${Math.round(ride.accuracy)} m`
        : 'GPS…';

  const scene = (
    <View style={s.mapArea}>
      <RideScene
        trail={ride.trail}
        position={ride.lastFix}
        heading={ride.heading}
        speed={recording ? ride.speed : 0}
        distanceM={ride.distanceM}
        dimmed={!recording}
        plan={plan?.route?.shape}
        nav={nav}
        accuracy={ride.demo ? null : ride.accuracy}
        toggleBottom={(plan ? 76 : 12) + (landscape ? 0 : radius.lg)}
      />
      {plan ? (
        <>
          <NavCard g={g} plan={plan} />
          <NavFooter g={g} plan={plan} now={now} bottom={landscape ? 0 : radius.lg} />
        </>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/destination', params: { kind: ride.kind } })}
          hitSlop={10}
          style={({ pressed }) => [s.mapPill, { opacity: pressed ? 0.75 : 1 }]}
        >
          <SearchIcon size={15} color={colors.paper} />
          <Text style={s.mapPillText}>Where to?</Text>
        </Pressable>
      )}
    </View>
  );

  // Big numerals sized to the space: Manrope's figures are wide, so the speed gets about a third of the width.
  const speedSize = landscape ? Math.min(height * 0.26, 150) : Math.min((width - 110) / 2.25, 140);
  const pairSize = landscape ? Math.min(height * 0.085, 36) : 34;

  const sheet = (
    <View style={[s.sheet, landscape && s.sheetSide]}>
      <View style={s.status}>
        <View style={s.statusLeft}>
          <View style={[s.dot, { backgroundColor: recording ? colors.rec : colors.fog }]} />
          <Text style={s.statusText}>{state}</Text>
        </View>
        <Text style={[s.statusText, (gpsWeak || gpsPaused) && { color: colors.amber }]}>{gpsText}</Text>
      </View>

      <View
        style={s.speedRow}
        accessible
        accessibilityLabel={run ? `Pace ${fmtPace(ride.smoothSpeed)} per kilometre` : `Speed ${fmtSpeed(ride.speed)} kilometres per hour`}
      >
        <TweenNumber
          value={run ? ride.smoothSpeed : ride.speed}
          format={run ? fmtPace : fmtSpeed}
          style={[s.speed, { fontSize: speedSize, lineHeight: speedSize * 1.02 }, !recording ? { color: colors.fog } : {}]}
        />
        <Text style={s.speedUnit}>{run ? '/km' : 'km/h'}</Text>
      </View>

      <View style={s.pair}>
        <View style={{ flex: 1 }}>
          <View style={s.pairRow}>
            <TweenNumber value={ride.distanceM} format={(m) => fmtKm(m)} style={[s.pairNum, { fontSize: pairSize }]} />
            <Text style={s.pairUnit}>km</Text>
          </View>
          <Text style={s.label}>Distance</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[s.pairNum, { fontSize: pairSize }]}>{fmtDuration(elapsed)}</Text>
          <Text style={s.label}>{run ? 'Run time' : 'Ride time'}</Text>
        </View>
      </View>

      <View style={s.tiles}>
        <Tile value={run ? fmtPace(avg) : fmtSpeed(avg)} label={run ? 'Avg /km' : 'Avg km/h'} />
        <Tile value={run ? fmtPace(ride.maxSpeed) : fmtSpeed(ride.maxSpeed)} label={run ? 'Best /km' : 'Max km/h'} />
        <Tile value={String(Math.round(ride.elevGain))} label="Climb m" />
        <Tile value={String(Math.round(kcal))} label="kcal" />
      </View>

      <View style={s.controls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={recording ? `Pause ${noun}` : `Resume ${noun}`}
          onPress={onPauseResume}
          style={({ pressed }) => [s.pause, !recording && s.resume, { opacity: pressed ? 0.75 : 1 }]}
        >
          {recording ? <PauseIcon size={24} color={colors.paper} /> : <PlayIcon size={24} color={colors.onAccent} />}
        </Pressable>
        <HoldButton title="Hold to finish" holdingTitle="Keep holding…" onComplete={onFinish} style={{ flex: 1 }} />
      </View>
    </View>
  );

  if (landscape) {
    return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ width: width * 0.5 }}>{scene}</View>
        {sheet}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {scene}
      {sheet}
    </View>
  );
}

/** A small stat on a soft tile. */
function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={s.tile} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={s.tileNum} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={s.tileLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const s = themed(() => ({
  screen: { flex: 1, backgroundColor: colors.ink },

  idle: { padding: space.md, paddingTop: space.sm, gap: space.md, paddingBottom: space.xl },
  idleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.xs },
  mapCard: { overflow: 'hidden' },
  weekCard: { gap: 2 },
  kicker: { color: colors.fog, fontFamily: fonts.bodySemi, fontSize: 14 },
  bigRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  bigNum: { color: colors.paper, fontFamily: fonts.numBold, fontSize: 52, lineHeight: 60, letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  bigUnit: { color: colors.fog, fontFamily: fonts.numMedium, fontSize: 22 },
  soft: { color: colors.fog, fontFamily: fonts.body, fontSize: type.body - 1 },
  link: { color: colors.fog, fontFamily: fonts.bodyMedium, fontSize: 14, textDecorationLine: 'underline' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.asphalt,
  },
  chipText: { color: colors.paper, fontFamily: fonts.bodySemi, fontSize: 13 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  whereTo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 4,
    minHeight: 58,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.asphalt,
  },
  whereToText: { color: colors.fog, fontFamily: fonts.bodySemi, fontSize: 17 },
  destDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 3, borderColor: colors.accent },
  destName: { color: colors.paper, fontFamily: fonts.bodySemi, fontSize: 16 },

  mapArea: { flex: 1, minHeight: 200 },
  mapPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.asphalt,
  },
  mapPillText: { color: colors.paper, fontFamily: fonts.bodySemi, fontSize: 14 },

  sheet: {
    backgroundColor: colors.asphalt,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    gap: space.md,
  },
  sheetSide: { flex: 1, marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, justifyContent: 'space-between' },
  status: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { color: colors.fog, fontFamily: fonts.bodySemi, fontSize: 13 },
  speedRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  speed: { color: colors.paper, fontFamily: fonts.numBold, fontVariant: ['tabular-nums'], letterSpacing: -3 },
  speedUnit: { color: colors.fog, fontFamily: fonts.numMedium, fontSize: 22 },
  pair: { flexDirection: 'row', gap: space.md },
  pairRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  pairNum: { color: colors.paper, fontFamily: fonts.num, fontVariant: ['tabular-nums'], letterSpacing: -1 },
  pairUnit: { color: colors.fog, fontFamily: fonts.numMedium, fontSize: 15 },
  label: { color: colors.fog, fontFamily: fonts.bodyMedium, fontSize: 13, marginTop: 1 },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1, paddingVertical: 10, paddingHorizontal: 8, borderRadius: radius.md, backgroundColor: colors.surface2 },
  tileNum: { color: colors.paper, fontFamily: fonts.num, fontSize: 19, fontVariant: ['tabular-nums'] },
  tileLabel: { color: colors.fog, fontFamily: fonts.bodyMedium, fontSize: 11, marginTop: 1 },
  controls: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  pause: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resume: { backgroundColor: colors.accent },
}));
