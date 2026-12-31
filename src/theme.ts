export const C = {
  // Brighter next-level palette (Jad 2026-12-26): vivid teal sea + sunny gold,
  // still deep enough for cream text contrast at phone size.
  bg: '#0B5563', bg2: '#0E7C86', panel: '#12808F', panel2: '#17A2B0',
  teal: '#14D8C4', tealBright: '#4FF0DC', gold: '#FFC93C', gold2: '#FFE082',
  cream: '#FFF9E6', ink: '#06323A', muted: '#D2F0F2', line: 'rgba(255,224,130,0.45)',
  red: '#FF6B57', green: '#4CE07A', blue: '#5AB0FF', purple: '#B79CFF', pink: '#FF8FC7',
};
export const FONT = 'Fredoka-Bold';
export const FONT2 = 'Baloo2-ExtraBold';
export const shadow = { shadowColor: '#03262E', shadowOpacity: 0.34, shadowRadius: 11, shadowOffset: { width: 0, height: 5 }, elevation: 6 } as const;
/** Shared premium surfaces: light catching the top edge, deepening to a
 *  shaded base. Used by buttons, pills, banners, cards and boards so the
 *  whole app reads as one illustrated set instead of flat fills. */
export const GRAD: Record<'gold' | 'teal' | 'panel' | 'deep' | 'red' | 'purple', [string, string, string]> = {
  gold: ['#FFF0B8', '#FFC93C', '#E09A06'],
  teal: ['#3ED6E8', '#17A2B0', '#0B6E7C'],
  panel: ['#1B93A6', '#12808F', '#0A5A68'],
  deep: ['#0E6E7E', '#0A4A57', '#06323A'],
  red: ['#FF9A86', '#FF6B57', '#D63A2A'],
  purple: ['#CDB4FF', '#9B7BFF', '#7A55D9'],
};
/** Soft top-edge highlight laid inside a rounded surface (parent clips). */
export const gloss = {
  position: 'absolute' as const, left: 3, right: 3, top: 2, height: '46%' as const,
  borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.20)',
};
