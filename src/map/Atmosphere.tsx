// Air over the 3D map: the far distance fades into a sky-coloured haze, thicker the more the camera
// tilts, and the corners darken a touch, so the tilted map reads as a landscape rather than a flat
// sheet with an edge. Drawn over the map, under everything else.
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { scheme } from '@/theme';

const SKY = {
  light: { top: '#CFE0F7', mid: '#E6EEF9', edge: '#0C1426' },
  dark: { top: '#0B1730', mid: '#0A1224', edge: '#000000' },
};

export function Atmosphere({ pitch }: { pitch: number }) {
  const c = SKY[scheme()];
  // No haze looking straight down; full haze at the steepest tilt.
  const haze = Math.max(0, Math.min(1, (pitch - 20) / 40));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="haze" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.top} stopOpacity={0.95 * haze} />
            <Stop offset="0.12" stopColor={c.mid} stopOpacity={0.7 * haze} />
            <Stop offset="0.32" stopColor={c.mid} stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id="vignette" cx="50" cy="62" r="72" gradientUnits="userSpaceOnUse">
            <Stop offset="0.6" stopColor={c.edge} stopOpacity={0} />
            <Stop offset="1" stopColor={c.edge} stopOpacity={scheme() === 'light' ? 0.1 : 0.35} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#haze)" />
        <Rect x="0" y="0" width="100" height="100" fill="url(#vignette)" />
      </Svg>
    </View>
  );
}
