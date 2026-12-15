// CyDrip design tokens: a bright day theme and a soft night theme that follow the phone's setting.
//
// Day is crisp off-white with deep navy type, easy to read in sunlight; night is a deep blue-black
// with soft white type, calm in the dark. One blue is kept for your route and one red for recording,
// and a teal accent marks the main action on each screen.
//
// The tokens are live: \`colors\` always returns the active theme, and \`themed()\` style sheets are
// built per theme on first use. The root layout sets the theme and redraws the app when it changes,
// so components read \`colors.x\` and \`s.x\` as before.
import { StyleSheet } from 'react-native';

export type Scheme = 'light' | 'dark';

type Palette = {
  /** Screen background. */
  ink: string;
  /** Raised surfaces: cards, inputs, the road view. */
  asphalt: string;
  /** A second, quieter surface: chips, pressed states, tracks of bars. */
  surface2: string;
  /** Hairlines and grids. */
  kerb: string;
  /** Secondary text. */
  fog: string;
  /** Primary text, and the fill of strong buttons (with \`ink\` on them). */
  paper: string;
  /** Your route, and only that. */
  lane: string;
  /** Recording, and destructive actions. */
  rec: string;
  /** Warnings: weak GPS. */
  amber: string;
  /** The main action on a screen. */
  accent: string;
  /** Text on the accent. */
  onAccent: string;
  /** Soft shadow for raised cards (day only; night uses hairlines). */
  shadow: string;
};

const DAY: Palette = {
  ink: '#F4F6FA',
  asphalt: '#FFFFFF',
  surface2: '#E9EDF4',
  kerb: '#DCE2EB',
  fog: '#5D6A80',
  paper: '#0C1426',
  lane: '#2F6BFF',
  rec: '#E5484D',
  amber: '#C2780A',
  accent: '#0D9C8B',
  onAccent: '#FFFFFF',
  shadow: 'rgba(16, 28, 54, 0.08)',
};

const NIGHT: Palette = {
  ink: '#0A0F1A',
  asphalt: '#131B2B',
  surface2: '#1B2539',
  kerb: '#26324A',
  fog: '#8C98AE',
  paper: '#EEF2F9',
  lane: '#5C9BFF',
  rec: '#FF5C61',
  amber: '#FBBF3C',
  accent: '#2DD4BF',
  onAccent: '#032621',
  shadow: 'rgba(0, 0, 0, 0)',
};

const PALETTES: Record<Scheme, Palette> = { light: DAY, dark: NIGHT };

let active: Scheme = 'dark';

/** Called by the root layout with the phone's setting, before the screens render. */
export function setScheme(s: Scheme) {
  active = s;
}

export const scheme = () => active;

/** The active theme's colours. */
export const colors: Palette = new Proxy({} as Palette, {
  get: (_, key: string) => PALETTES[active][key as keyof Palette],
});

/** The night colours, for places outside the app's screens (the recording notification). */
export const nightColors = NIGHT;

/**
 * A style sheet built per theme on first use. Write the factory as you would \`StyleSheet.create\`'s
 * argument, reading \`colors\`; read the result as \`s.name\`.
 */
/** What StyleSheet.create accepts. */
type Sheet = Parameters<typeof StyleSheet.create>[0];

export function themed<S extends Sheet>(factory: () => S & Sheet): Readonly<S> {
  const built: Partial<Record<Scheme, Readonly<S>>> = {};
  return new Proxy({} as Readonly<S>, {
    get: (_, key: string) => {
      built[active] ??= StyleSheet.create(factory());
      return built[active]![key as keyof S];
    },
  });
}

// Manrope: a calm, rounded geometric sans with open shapes and tabular figures, so numbers keep
// still while they change.
export const fonts = {
  body: 'Manrope_400Regular',
  bodyMedium: 'Manrope_500Medium',
  bodySemi: 'Manrope_600SemiBold',
  numMedium: 'Manrope_600SemiBold',
  num: 'Manrope_700Bold',
  numBold: 'Manrope_800ExtraBold',
};

// Type scale (≈ perfect fourth, 1.333) for UI; ride numerals are sized to the screen.
export const type = {
  caption: 13,
  body: 16,
  title: 21,
  stat: 26,
  display: 44,
};

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };

/** Corner radii: soft and generous, with cards rounder than controls. */
export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
