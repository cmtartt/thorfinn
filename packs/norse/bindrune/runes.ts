// The 24 runes of the Elder Futhark as centre lines, 60 units tall and drawn 4 wide.
// Taken from the drawing credited in CREDITS.md. Each path is the points a pen passes through; shapes.ts splits them
// into strokes. `sharp` paths have pointed corners, `flat` ones have the point cut off.
export interface Rune { id: string; label: string; sharp: string[]; flat: string[] }
export const LINE = 4;

export const runes: Rune[] = [
  { id: 'fehu', label: 'Fehu', sharp: ['2,60 2,0', '25,2 2,25', '25,17 2,40'], flat: [] },
  { id: 'uruz', label: 'Uruz', sharp: [], flat: ['2,60 2,1 34,59'] },
  { id: 'thurisaz', label: 'Thurisaz', sharp: ['2,60 2,0'], flat: ['2,16 23,30 2,44'] },
  { id: 'ansuz', label: 'Ansuz', sharp: ['0,2 4,2 16,12', '16,27 2,15.33', '2,60 2,0'], flat: [] },
  { id: 'raidho', label: 'Raidho', sharp: ['2,60 2,0'], flat: ['0,2 4,2 20,16 3,30 22,59'] },
  { id: 'kenaz', label: 'Kenaz', sharp: [], flat: ['24,52 2,30 24,8'] },
  { id: 'gebo', label: 'Gebo', sharp: ['2,1 28.56,59', '2,59 28,1'], flat: [] },
  { id: 'wunjo', label: 'Wunjo', sharp: ['2,60 2,0', '0,2 4,2 18,14'], flat: ['2,26 18,14 4,2'] },
  { id: 'hagalaz', label: 'Hagalaz', sharp: ['2,0 2,60', '38,60 38,0', '2,17 38,43'], flat: [] },
  { id: 'naudiz', label: 'Naudiz', sharp: ['12,0 12,60', '23,30 1,20'], flat: [] },
  { id: 'isa', label: 'Isa', sharp: ['2,60 2,0'], flat: [] },
  { id: 'jera', label: 'Jera', sharp: [], flat: ['20,7.5 2,22.5 20,37.5', '18,22.5 36,37.5 18,52.5'] },
  { id: 'ihwa', label: 'Ihwa', sharp: ['18,0 18,60', '16,2 20,2 34,8', '20,58 16,58 2,52'], flat: [] },
  { id: 'perthro', label: 'Perthro', sharp: ['2,60 2,0', '0,2 4,2 13,9 23,1', '0,58 4,58 13,51 23,59'], flat: [] },
  { id: 'elhaz', label: 'Elhaz', sharp: ['1,1 20,20 39,1', '20,0 20,60'], flat: [] },
  { id: 'sowilo', label: 'Sowilo', sharp: [], flat: ['22,58 2,44 22,30 2,16 22,2'] },
  { id: 'tiwaz', label: 'Tiwaz', sharp: ['20,60 20,0', '38,14 22,2 18,2 2,14'], flat: [] },
  { id: 'berkano', label: 'Berkano', sharp: ['2,60 2,0'], flat: ['0,2 4,2 23,15 2,30 23,45 4,58 0,58'] },
  { id: 'ehwaz', label: 'Ehwaz', sharp: ['2,60 2,0', '0,2 4,2 20,18 36,2 40,2', '38,60 38,0'], flat: [] },
  { id: 'mannaz', label: 'Mannaz', sharp: ['2,60 2,0', '38,60 38,0', '0,2 4,2 38,24', '40,2 36,2 2,24'], flat: [] },
  { id: 'laguz', label: 'Laguz', sharp: ['2,60 2,0', '0,2 4,2 22,18'], flat: [] },
  { id: 'ingwaz', label: 'Ingwaz', sharp: ['16,45 29,30 16,15', '16,15 3,30 16,45'], flat: ['3,30 16,15 29,30', '3,30 16,45 29,30'] },
  { id: 'dagaz', label: 'Dagaz', sharp: ['2,60 2,0', '38,60 38,0', '0,58 4,58 36,2 40,2', '0,2 4,2 36,58 40,58'], flat: [] },
  { id: 'othala', label: 'Othala', sharp: ['1.5,56 37,20.5 20,3.5 3,20.5 38.5,56'], flat: [] },
];
