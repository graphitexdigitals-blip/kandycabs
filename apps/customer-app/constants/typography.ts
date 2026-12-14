import { StyleSheet, Platform } from 'react-native';

/**
 * Universal Brand Typography for Kandy Cabs Customer App
 * Uses collision-proof bundled font names ('KandyRoboto-*') so Android OEM themes
 * (SamsungOne, MiSans, OnePlus Sans, custom device fonts) can NEVER override Roboto.
 */
export const APP_FONT = 'KandyRoboto-Regular';
export const APP_FONT_MEDIUM = 'KandyRoboto-Medium';
export const APP_FONT_BOLD = 'KandyRoboto-Bold';
export const APP_FONT_BLACK = 'KandyRoboto-Black';

const ROBOT_ALIAS_FAMILIES = new Set([
  'Roboto',
  'Roboto-Regular',
  'Roboto-Medium',
  'Roboto-Bold',
  'Roboto-Black',
  'KandyRoboto-Regular',
  'KandyRoboto-Medium',
  'KandyRoboto-Bold',
  'KandyRoboto-Black',
  'System',
  'sans-serif',
  'sans-serif-medium',
  'sans-serif-light',
]);

/**
 * Maps fontWeight to the matching collision-proof bundled KandyRoboto .ttf file.
 * Preserves vector icons (Ionicons, MaterialIcons, etc.) completely untouched.
 * On Android, clears raw 'fontWeight' once the exact weight .ttf is chosen so Android
 * never falls back to the phone's OEM system bold font.
 */
export function resolveRobotoStyle(style: any) {
  const flat = StyleSheet.flatten(style) || {};
  const currentFamily = flat.fontFamily;

  // Leave vector icon fonts and non-Roboto custom fonts completely untouched
  if (currentFamily && !ROBOT_ALIAS_FAMILIES.has(currentFamily)) {
    return undefined;
  }

  const weight = flat.fontWeight !== undefined ? String(flat.fontWeight) : '';
  let family = APP_FONT;

  if (weight === '900' || currentFamily === 'KandyRoboto-Black' || currentFamily === 'Roboto-Black') {
    family = APP_FONT_BLACK;
  } else if (
    weight === 'bold' ||
    weight === '700' ||
    weight === '800' ||
    currentFamily === 'KandyRoboto-Bold' ||
    currentFamily === 'Roboto-Bold'
  ) {
    family = APP_FONT_BOLD;
  } else if (
    weight === '500' ||
    weight === '600' ||
    currentFamily === 'KandyRoboto-Medium' ||
    currentFamily === 'Roboto-Medium'
  ) {
    family = APP_FONT_MEDIUM;
  }

  if (Platform.OS === 'android') {
    return { fontFamily: family, fontWeight: undefined };
  }
  return { fontFamily: family };
}

/**
 * Formats names into clean Title Case (First letter of each word capitalized, rest lowercase).
 * Handles:
 * "RRaakshith" -> "Rrakshith"
 * "rakshith shetty" -> "Rakshith Shetty"
 * "RAMESH KUMAR (TEST DRIVER)" -> "Ramesh Kumar (Test Driver)"
 */
export function formatTitleCase(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (!word) return '';
      const match = word.match(/^([^a-zA-Z]*)([a-zA-Z])(.*)$/);
      if (match) {
        const [, prefix, firstLetter, rest] = match;
        return prefix + firstLetter.toUpperCase() + rest.toLowerCase();
      }
      return word;
    })
    .join(' ');
}
