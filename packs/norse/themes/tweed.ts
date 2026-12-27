import type { Theme } from '../../schema.ts';

// Lovat wool, a bottle green lining, oxblood brogues and a navy tie.
const theme: Theme = { id: 'tweed', label: 'Tweed jacket', look: {
  light: {
    background: '#d3d1c4', surface: '#e8e6db', text: '#24261f', mutedText: '#4d5046',
    primary: '#6b1f2a', onPrimary: '#fbf3ea', danger: '#a5170f', onDanger: '#fff6ef',
    border: '#aba995', link: '#23406b', circle: '#2f5238', nav: '#24382e',
    onNav: '#eeeadb', navMuted: '#b9c2ae', navActive: '#3a5446', input: '#faf8f0',
    inputBorder: '#67685c', focus: '#23406b',
  },
  dark: {
    background: '#1b1e1a', surface: '#282c26', text: '#e8e4d5', mutedText: '#b3b2a1',
    primary: '#cda650', onPrimary: '#201603', danger: '#ff9d88', onDanger: '#3d0b03',
    border: '#444a40', link: '#9dbbe6', circle: '#9cc7a2', nav: '#121713',
    onNav: '#e8e4d5', navMuted: '#a5aa99', navActive: '#2f3d34', input: '#363b33',
    inputBorder: '#989a8a', focus: '#d9b968',
  },
  fonts: { heading: 'System', body: 'System' }, cornerRadius: 6, spacingUnit: 4,
  accents: [
    { id: 'madder', label: 'Madder red', light: '#8a2b20', dark: '#f0a08c' },
    { id: 'woad', label: 'Woad blue', light: '#1f4a73', dark: '#92bde2' },
    { id: 'green', label: 'Weld green', light: '#3c5520', dark: '#a9c474' },
    { id: 'ochre', label: 'Ochre', light: '#77500a', dark: '#e3b75c' },
    { id: 'heather', label: 'Heather', light: '#6a3a5c', dark: '#d7a6c8' },
    { id: 'peat', label: 'Peat', light: '#4a3324', dark: '#cdb294' },
  ],
} };
export default theme;
