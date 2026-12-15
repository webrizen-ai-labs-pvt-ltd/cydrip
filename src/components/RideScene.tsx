import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setViewMode, useViewMode } from '@/lib/settings';
import { MAP_AVAILABLE } from '@/map/available';
import { StreetMap } from '@/map/StreetMap';
import type { MapNav } from '@/map/useDirector';
import { colors, fonts, themed } from '@/theme';
import { FlexRoadView } from './RoadView';

/**
 * The view at the top of the ride and start screens: the 3D street map when we know where you are,
 * otherwise (or when you pick "Simple") the grid road view, which needs no data connection.
 */
export function RideScene({
  trail,
  position,
  heading,
  speed = 0,
  distanceM,
  dimmed,
  plan,
  overview,
  nav,
  accuracy,
  toggleBottom = 12,
}: {
  trail: [number, number][];
  position: { lat: number; lon: number } | null;
  heading: number | null;
  /** Current speed, m/s: the map glides ahead at it between fixes. */
  speed?: number;
  distanceM: number;
  dimmed?: boolean;
  /** Planned route to a destination, if any. */
  plan?: [number, number][] | null;
  /** Show the whole planned route instead of chasing you. */
  overview?: boolean;
  /** Where you are on the planned route, for the camera at turns and the turn drawn on the road. */
  nav?: MapNav | null;
  /** GPS uncertainty, metres. */
  accuracy?: number | null;
  /** How far up from the bottom to put the map/simple switch, so it clears anything floating there. */
  toggleBottom?: number;
}) {
  const mode = useViewMode();
  const hasPlan = plan != null && plan.length > 1;
  const showMap = MAP_AVAILABLE && mode === 'map' && (position != null || hasPlan);

  return (
    <View style={styles.wrap}>
      {showMap ? (
        <StreetMap
          track={trail}
          plan={plan}
          follow={position ? { ...position, heading, speed } : null}
          overview={overview && hasPlan}
          nav={nav}
          accuracy={accuracy}
          dimmed={dimmed}
        />
      ) : (
        <FlexRoadView trail={trail} heading={heading} distanceM={distanceM} dimmed={dimmed} />
      )}
      {MAP_AVAILABLE && (position != null || hasPlan) ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={mode === 'map' ? 'Switch to simple view' : 'Switch to 3D map'}
        onPress={() => setViewMode(mode === 'map' ? 'simple' : 'map')}
        hitSlop={10}
        style={({ pressed }) => [styles.toggle, { bottom: toggleBottom, opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={styles.toggleText}>{mode === 'map' ? 'Simple view' : '3D map'}</Text>
      </Pressable>
      ) : null}
    </View>
  );
}

const styles = themed(() => ({
  wrap: { flex: 1, minHeight: 160 },
  toggle: {
    position: 'absolute',
    right: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.asphalt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.kerb,
  },
  toggleText: { color: colors.paper, fontFamily: fonts.bodySemi, fontSize: 13 },
}));
