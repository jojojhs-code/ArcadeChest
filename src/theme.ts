export const C = {
  // Bright theme (Jad 2026-12-30, approved renders docs/references/bright-approved):
  // light airy worlds, vivid glossy pieces, teal+gold trim only.
  // NOTE semantics: `cream` is now primary TEXT on light (dark teal ink),
  // `panel` is a white board surface. Use '#FFFFFF' explicitly for text on teal.
  bg: '#FFF6E3', bg2: '#DFF4FB', panel: '#FFFFFF', panel2: '#E6F7F3',
  teal: '#12B5A5', tealBright: '#2FE6C8', gold: '#FFC93C', gold2: '#B97E10',
  cream: '#0B4A57', ink: '#06323A', muted: '#4E7A85', line: 'rgba(185,126,16,0.45)',
  red: '#FF6B57', green: '#22C55E', blue: '#2E9BFF', purple: '#9B6BFF', pink: '#FF8FC7',
};
export const FONT = 'Fredoka-Bold';
export const FONT2 = 'Baloo2-ExtraBold';
export const shadow = { shadowColor: '#8A6A3A', shadowOpacity: 0.22, shadowRadius: 11, shadowOffset: { width: 0, height: 5 }, elevation: 6 } as const;
/** Shared premium surfaces: light catching the top edge, deepening to a
 *  shaded base. Bright set: white/cream boards, teal/gold accents. */
export const GRAD: Record<'gold' | 'teal' | 'panel' | 'deep' | 'red' | 'purple', [string, string, string]> = {
  gold: ['#FFF0B8', '#FFC93C', '#E09A06'],
  teal: ['#3ED6C8', '#12A594', '#0B7C86'],
  panel: ['#FFFFFF', '#FFF9EC', '#FFEFD2'],
  deep: ['#EAF7FB', '#D8F0F7', '#BFE6F2'],
  red: ['#FF9A86', '#FF6B57', '#D63A2A'],
  purple: ['#D8C6FF', '#9B7BFF', '#7A55D9'],
};
/** Soft top-edge highlight laid inside a rounded surface (parent clips). */
export const gloss = {
  position: 'absolute' as const, left: 3, right: 3, top: 2, height: '46%' as const,
  borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)',
};
/** Per-game bright worlds from approved renders (bg gradient + accent). */
export const WORLD: Record<string, { bg: [string, string, string]; accent: string }> = {
  matching: { bg: ['#FFF9E6', '#E3F4FB', '#CDEFF8'], accent: '#00B8C4' },
  warship: { bg: ['#BDEBFF', '#7ED3F7', '#4FB8E8'], accent: '#1E7FE0' },
  snake: { bg: ['#E9FBDD', '#C9F2B8', '#A8E68F'], accent: '#22C55E' },
  '2048': { bg: ['#FFF3E0', '#FFE3C2', '#FFD1A3'], accent: '#F5A623' },
  sudoku: { bg: ['#F3EFFF', '#E4DCFF', '#D2C6FF'], accent: '#7C6CFF' },
  mines: { bg: ['#EAFBEA', '#D2F3D8', '#B8EAC4'], accent: '#E07B39' },
  memory: { bg: ['#FFF0F3', '#FFE0E8', '#FFD2E2'], accent: '#F062A8' },
  tictac: { bg: ['#E8F6FF', '#D2EDFF', '#BDE4FF'], accent: '#00C2A8' },
  connect4: { bg: ['#E8F6FF', '#D6F0FF', '#FFE9C9'], accent: '#FF5A45' },
  solitaire: { bg: ['#E9FBEE', '#CDF3DA', '#AEE8C2'], accent: '#2FBF71' },
  word: { bg: ['#F3EFFF', '#E6DEFF', '#D8CCFF'], accent: '#9B6BFF' },
  blocks: { bg: ['#EAF6F4', '#D8EEE9', '#C2E3DC'], accent: '#0F766E' },
  hangman: { bg: ['#E8F6FF', '#D8F0FF', '#FFEFD2'], accent: '#5B9BFF' },
  checkers: { bg: ['#FFF6E3', '#FFEAD1', '#FFDDB8'], accent: '#F05252' },
  boltsort: { bg: ['#EAFBF2', '#D4F4E4', '#BCEBD2'], accent: '#5B8DEF' },
  petqueens: { bg: ['#FFF0F6', '#FFE4F0', '#F3E8FF'], accent: '#FF8FAB' },
  arrowescape: { bg: ['#FFF9E6', '#F3EFFF', '#E4DCFF'], accent: '#FFB300' },
  mazeroller: { bg: ['#E8F6FF', '#D2F0FB', '#BDEAF5'], accent: '#26C6DA' },
  helixbounce: { bg: ['#FFF0E6', '#FFE0F0', '#EAD9FF'], accent: '#AB47BC' },
};

