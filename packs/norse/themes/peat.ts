import type { Theme } from '../../schema.ts';

// Red, black and white are kept apart in every theme on purpose; together they read as far-right.
const theme: Theme = { id: 'peat', label: 'Peat and oat', look: {
  light: {
    background: '#e4d6be', surface: '#f2e8d6', text: '#2b1d13', mutedText: '#5c4735',
    primary: '#8a2b20', onPrimary: '#fff6ea', danger: '#ab1408', onDanger: '#fff6ea', border: '#bfa985',
    link: '#1f4a73', circle: '#3c5520', nav: '#38271b', onNav: '#f4e8d4', navMuted: '#d0bb9f', navActive: '#553d2b',
    input: '#fdf9f1', inputBorder: '#766c62', focus: '#1f4a73',
  },
  dark: {
    background: '#1d140e', surface: '#2b1f17', text: '#f2e5d1', mutedText: '#c4af95',
    primary: '#d8664e', onPrimary: '#1d0803', danger: '#ff9a83', onDanger: '#3d0b03', border: '#4f3d2f',
    link: '#92bde2', circle: '#a9c474', nav: '#130c08', onNav: '#f2e5d1', navMuted: '#b8a489', navActive: '#38281d',
    input: '#3b2c21', inputBorder: '#a3978b', focus: '#92bde2',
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
