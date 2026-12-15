// Native 3D street map (Android/iOS) using MapLibre. Loaded only via StreetMap.tsx when the native
// module is present; the web build uses StreetMap.web.tsx.
//
// While chasing you, the camera aims a second ahead of your last fix and glides there over a second, so
// the view moves smoothly at your speed between GPS fixes. How close and how tilted it is comes from
// the camera director (director.ts): wider as you speed up, closing in and tilting up into turns, and
// sooner and closer at junctions that are easy to get wrong. Your arrow is drawn at the fixed spot the
// camera keeps you in, so it never jumps. The map also hands the roads it draws around you to road
// snapping and the director (lib/roads.ts).
import { Camera, GeoJSONSource, Layer, Map, type MapRef, Marker } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { addRoadFeatures, ROAD_LAYERS } from '@/lib/roads';
import { colors, fonts, themed } from '@/theme';
import { Atmosphere } from './Atmosphere';
import { DestPin } from './DestPin';
import {
  aheadCasing,
  aheadGlow,
  aheadLine,
  ATTRIBUTION,
  FOLLOW,
  FOLLOW_AT,
  leadPoint,
  mapStyle,
  planLine,
  routeGlow,
  ROUTE_LAYOUT,
  routeLine,
  routeGeoJSON,
  trackBounds,
  turnPaint,
} from './style';
import type { StreetMapProps } from './types';
import { metresPerPoint, useDirector } from './useDirector';
import { ARROW_BOX, YouArrow } from './YouArrow';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const lineOrEmpty = (t: [number, number][] | null | undefined) => (t && t.length > 1 ? routeGeoJSON(t) : EMPTY);

export function NativeStreetMap({
  track,
  plan,
  follow,
  nav,
  accuracy,
  overview,
  interactive = false,
  dimmed,
  style,
}: StreetMapProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const map = useRef<MapRef>(null);
  const lastQuery = useRef(0);
  // Built once: the app is redrawn from scratch when day turns to night.
  const paint = useMemo(
    () => ({
      style: mapStyle(),
      plan: planLine(),
      glow: routeGlow(),
      line: routeLine(),
      aheadGlow: aheadGlow(),
      aheadCasing: aheadCasing(),
      ahead: aheadLine(),
      turn: turnPaint(),
    }),
    [],
  );
  const dest = plan && plan.length > 1 ? plan[plan.length - 1] : null;
  const lat = follow?.lat;
  const lon = follow?.lon;
  const chasing = follow != null && !overview;
  const { shot, marks, ahead } = useDirector({ follow, nav, height: size.height, active: chasing });

  const route = useMemo(() => lineOrEmpty(track), [track]);
  const planned = useMemo(() => lineOrEmpty(plan), [plan]);
  // While guiding, the bright line is only the part still ahead; otherwise all of the plan.
  const aheadData = useMemo(() => lineOrEmpty(ahead ?? plan), [ahead, plan]);

  const bounds = useMemo(() => {
    const all = [...(plan ?? []), ...track, ...(lat != null && lon != null ? [[lat, lon] as [number, number]] : [])];
    return all.length > 1 ? trackBounds(all) : null;
    // Overview reframes as you move only when the route changes, not every fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, track, overview ? null : lat, overview ? null : lon]);

  // Collect the roads drawn ahead of and around you for snapping and for reading junctions, at most
  // every 1.5 s.
  useEffect(() => {
    if (!chasing || !size.width) return;
    const now = Date.now();
    if (now - lastQuery.current < 1500) return;
    lastQuery.current = now;
    const x = size.width / 2;
    const y = size.height * FOLLOW_AT;
    map.current
      ?.queryRenderedFeatures(
        [
          [Math.max(0, x - 220), Math.max(0, size.height * 0.12)],
          [Math.min(size.width, x + 220), Math.min(size.height, y + 140)],
        ],
        { layers: ROAD_LAYERS },
      )
      .then(addRoadFeatures)
      .catch(() => {});
  }, [chasing, lat, lon, size]);

  // Chase: aim where you'll be in a second and glide there in a second, so motion never stops between
  // fixes. You sit 70% of the way down the view so most of the screen shows what's ahead.
  const lead = follow ? leadPoint(follow.lat, follow.lon, follow.heading, follow.speed) : null;
  const zoom = shot?.zoom ?? FOLLOW.zoom;
  const pitch = shot?.pitch ?? FOLLOW.pitch;
  const bearing = shot?.bearing ?? follow?.heading ?? 0;
  const camera =
    chasing && lead
      ? {
          center: [lead.lon, lead.lat] as [number, number],
          zoom,
          pitch,
          bearing,
          padding: { top: size.height * (FOLLOW_AT - 0.5) * 2, bottom: 0, left: 0, right: 0 },
          duration: 1000,
          easing: 'linear' as const,
        }
      : bounds
        ? { bounds, padding: { top: 56, bottom: 48, left: 40, right: 40 }, pitch: overview ? 30 : 40, bearing: 0, duration: 600 }
        : null;

  const weak = accuracy != null && accuracy > 30;
  const turn = follow?.heading != null ? follow.heading - bearing : 0;

  return (
    <View style={[styles.wrap, style]} onLayout={(e) => setSize(e.nativeEvent.layout)}>
      <Map
        ref={map}
        style={StyleSheet.absoluteFill}
        mapStyle={paint.style}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        doubleTapHoldZoom={interactive}
        touchRotate={interactive}
        touchPitch={interactive}
        logo={false}
        compass={false}
        attribution={false}
      >
        {camera ? <Camera {...camera} /> : null}
        {/* Always mounted, empty when unused, so the layers keep this drawing order. */}
        <GeoJSONSource id="plan" data={planned}>
          <Layer id="plan-line" type="line" layout={ROUTE_LAYOUT} paint={paint.plan as never} />
        </GeoJSONSource>
        <GeoJSONSource id="turn-spot" data={marks ?? EMPTY}>
          <Layer id="turn-spot" type="circle" filter={['==', ['get', 'part'], 'spot'] as never} paint={paint.turn.spot as never} />
        </GeoJSONSource>
        <GeoJSONSource id="ahead" data={aheadData}>
          <Layer id="ahead-glow" type="line" layout={ROUTE_LAYOUT} paint={paint.aheadGlow as never} />
          <Layer id="ahead-casing" type="line" layout={ROUTE_LAYOUT} paint={paint.aheadCasing as never} />
          <Layer id="ahead-line" type="line" layout={ROUTE_LAYOUT} paint={paint.ahead as never} />
        </GeoJSONSource>
        <GeoJSONSource id="route" data={route}>
          <Layer id="route-glow" type="line" layout={ROUTE_LAYOUT} paint={paint.glow as never} />
          <Layer id="route-line" type="line" layout={ROUTE_LAYOUT} paint={paint.line as never} />
        </GeoJSONSource>
        <GeoJSONSource id="turn" data={marks ?? EMPTY}>
          <Layer id="turn-shaft-casing" type="line" layout={ROUTE_LAYOUT} filter={['==', ['get', 'part'], 'shaft'] as never} paint={paint.turn.shaftCasing as never} />
          <Layer id="turn-head-edge" type="line" layout={ROUTE_LAYOUT} filter={['==', ['get', 'part'], 'head'] as never} paint={paint.turn.headEdge as never} />
          <Layer id="turn-shaft" type="line" layout={ROUTE_LAYOUT} filter={['==', ['get', 'part'], 'shaft'] as never} paint={paint.turn.shaft as never} />
          <Layer id="turn-head" type="fill" filter={['==', ['get', 'part'], 'head'] as never} paint={paint.turn.head as never} />
          <Layer id="turn-ring" type="fill-extrusion" filter={['==', ['get', 'part'], 'ring'] as never} paint={paint.turn.ring as never} />
        </GeoJSONSource>
        {dest ? (
          <Marker lngLat={[dest[1], dest[0]]} anchor="center">
            <DestPin />
          </Marker>
        ) : null}
        {follow && !chasing ? (
          <Marker lngLat={[follow.lon, follow.lat]} anchor="center">
            <YouArrow scale={0.7} />
          </Marker>
        ) : null}
      </Map>
      {chasing ? <Atmosphere pitch={pitch} /> : null}
      {chasing && size.height ? (
        <View
          pointerEvents="none"
          style={[styles.you, { left: size.width / 2 - ARROW_BOX / 2, top: size.height * FOLLOW_AT - ARROW_BOX / 2 }]}
        >
          <YouArrow
            tilt={pitch}
            turn={turn}
            speed={follow?.speed ?? 0}
            weak={weak}
            accuracyPx={weak && lat != null ? accuracy! / metresPerPoint(lat, zoom) : 0}
          />
        </View>
      ) : null}
      {dimmed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim]} /> : null}
      {/* OpenStreetMap's licence requires this credit to stay visible. */}
      <Text style={styles.credit} pointerEvents="none">
        {ATTRIBUTION}
      </Text>
    </View>
  );
}

const styles = themed(() => ({
  wrap: { flex: 1, alignSelf: 'stretch', minHeight: 160, backgroundColor: colors.ink, overflow: 'hidden' },
  you: { position: 'absolute', width: ARROW_BOX, height: ARROW_BOX, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: colors.ink, opacity: 0.45 },
  credit: { position: 'absolute', left: 8, bottom: 6, color: colors.fog, fontFamily: fonts.body, fontSize: 10, opacity: 0.8 },
}));
