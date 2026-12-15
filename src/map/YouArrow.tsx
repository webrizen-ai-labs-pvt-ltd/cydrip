// "You" on the map: a bevelled arrow lying on the road in 3D.
//
// It is tilted back with the map (so it lies on the street rather than floating over it), turned on
// the ground when the camera looks a little off your heading at turns, and drawn in layers:
//   - a soft ground shadow and a glow in your route's colour,
//   - a ring that pulses out like sonar while you're moving,
//   - a light trail behind you that grows with speed,
//   - the arrow itself, with a lit and a shaded face, a thickness edge and a white rim.
// When GPS is weak it turns grey and shows how far off the fix may be.
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Polygon, RadialGradient, Stop } from 'react-native-svg';

import { colors } from '@/theme';

/** The arrow's box, in points. Keep the chase overlay centred on this. */
export const ARROW_BOX = 120;

// Arrow outline in a -60…60 box, tip up: tip, right wing, notch, left wing.
const TIP: [number, number] = [0, -30];
const RIGHT: [number, number] = [22, 25];
const NOTCH: [number, number] = [0, 13];
const LEFT: [number, number] = [-22, 25];
const pts = (...p: [number, number][]) => p.map(([x, y]) => `${x},${y}`).join(' ');

/** Static SVG markup of the arrow, for places that need a string (the web map's markers). */
export function arrowSvg(size = 44) {
  const c = colors.lane;
  return `<svg width="${size}" height="${size}" viewBox="-36 -36 72 72" xmlns="http://www.w3.org/2000/svg">
<polygon points="${pts(TIP, RIGHT, NOTCH, LEFT)}" transform="translate(0 3)" fill="rgba(0,0,0,.35)"/>
<polygon points="${pts(TIP, NOTCH, LEFT)}" fill="${c}"/>
<polygon points="${pts(TIP, RIGHT, NOTCH)}" fill="${c}" opacity=".78"/>
<polygon points="${pts(TIP, RIGHT, NOTCH, LEFT)}" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>
</svg>`;
}

const native = Platform.OS !== 'web';

export function YouArrow({
  tilt = 0,
  turn = 0,
  speed = 0,
  weak = false,
  accuracyPx = 0,
  scale = 1,
}: {
  /** Map tilt, degrees: the arrow leans back by most of it so it lies on the road. */
  tilt?: number;
  /** Degrees to turn the arrow on the ground (your heading minus the camera's). */
  turn?: number;
  /** m/s: sets the pulse and the length of the light trail. */
  speed?: number;
  /** Weak or rough GPS: grey arrow and an uncertainty ring. */
  weak?: boolean;
  /** Radius of the GPS uncertainty on screen, points (drawn when weak). */
  accuracyPx?: number;
  scale?: number;
}) {
  const [pulse] = useState(() => new Animated.Value(0));
  const moving = speed > 0.8;

  useEffect(() => {
    if (!moving) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    );
    loop.start();
    return () => loop.stop();
  }, [moving, pulse]);

  const body = weak ? colors.fog : colors.lane;
  const trail = Math.min(46, speed * 4.5);
  // Lie on the road, but not all the way: fully flat at 60° would be too thin to read.
  const lean = Math.max(0, Math.min(tilt * 0.8, 52));
  const ground = [{ perspective: 600 }, { rotateX: `${lean}deg` }, { rotateZ: `${turn}deg` }, { scale }];
  const ring = Math.min(160, Math.max(0, accuracyPx));

  return (
    <View pointerEvents="none" style={{ width: ARROW_BOX, height: ARROW_BOX, alignItems: 'center', justifyContent: 'center' }}>
      {weak && ring > 24 ? (
        <View
          style={{
            position: 'absolute',
            width: ring * 2,
            height: ring * 2,
            borderRadius: ring,
            borderWidth: 1.5,
            borderColor: colors.amber,
            backgroundColor: colors.amber + '1A',
            transform: ground,
          }}
        />
      ) : null}
      {moving ? (
        <Animated.View
          style={{
            position: 'absolute',
            width: 96,
            height: 96,
            borderRadius: 48,
            borderWidth: 2,
            borderColor: body,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
            transform: [...ground, { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }],
          }}
        />
      ) : null}
      <View style={{ position: 'absolute', width: ARROW_BOX, height: ARROW_BOX, transform: ground }}>
        <Svg width={ARROW_BOX} height={ARROW_BOX} viewBox="-60 -60 120 120">
          <Defs>
            <RadialGradient id="glow" cx="0" cy="0" r="46" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={body} stopOpacity={0.42} />
              <Stop offset="0.55" stopColor={body} stopOpacity={0.14} />
              <Stop offset="1" stopColor={body} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="shadow" cx="0" cy="8" r="26" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#000" stopOpacity={0.45} />
              <Stop offset="1" stopColor="#000" stopOpacity={0} />
            </RadialGradient>
            <LinearGradient id="trail" x1="0" y1="18" x2="0" y2={18 + trail} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={body} stopOpacity={0.55} />
              <Stop offset="1" stopColor={body} stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id="lit" x1="-22" y1="-30" x2="0" y2="25" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.35} />
              <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Ellipse cx={0} cy={0} rx={46} ry={46} fill="url(#glow)" />
          {trail > 4 ? <Polygon points={pts([-15, 18], [15, 18], [3, 18 + trail], [-3, 18 + trail])} fill="url(#trail)" /> : null}
          <Ellipse cx={0} cy={9} rx={26} ry={22} fill="url(#shadow)" />
          <G>
            {/* Thickness: the arrow's edge, seen a few points below its top face. */}
            <Polygon points={pts(TIP, RIGHT, NOTCH, LEFT)} transform="translate(0 4)" fill={body} />
            <Polygon points={pts(TIP, RIGHT, NOTCH, LEFT)} transform="translate(0 4)" fill="#000" opacity={0.45} />
            {/* Top face: the left half catches the light, the right half is in shade. */}
            <Polygon points={pts(TIP, NOTCH, LEFT)} fill={body} />
            <Polygon points={pts(TIP, NOTCH, LEFT)} fill="url(#lit)" />
            <Polygon points={pts(TIP, RIGHT, NOTCH)} fill={body} />
            <Polygon points={pts(TIP, RIGHT, NOTCH)} fill="#000" opacity={0.22} />
            <Path d={`M${pts(TIP)} L${pts(RIGHT)} L${pts(NOTCH)} L${pts(LEFT)} Z`} fill="none" stroke="#FFFFFF" strokeWidth={4} strokeLinejoin="round" />
            {/* Ridge down the middle where the two faces meet. */}
            <Path d={`M${pts(TIP)} L${pts(NOTCH)}`} stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={1.5} />
          </G>
        </Svg>
      </View>
    </View>
  );
}
