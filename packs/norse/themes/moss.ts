import type { Theme } from '../../schema.ts';

const theme: Theme = { id: 'moss', label: 'Moss and stone', look: {
  light: {
    background: '#dedac9', surface: '#eeebdd', text: '#23231a', mutedText: '#53513f',
    primary: '#7c3a1e', onPrimary: '#fdf5e9', danger: '#a81a10', onDanger: '#fff6ee',
    border: '#b9b49b', link: '#1c4a68', circle: '#3a5a1e', nav: '#2f4023',
    onNav: '#f0f0e0', navMuted: '#c1cba9', navActive: '#48603a', input: '#fbfaf2',
    inputBorder: '#6f6c5c', focus: '#1c4a68',
  },
  dark: {
    background: '#161a11', surface: '#222819', text: '#ebe8d6', mutedText: '#b5b299',
    primary: '#d47a50', onPrimary: '#1f0c03', danger: '#ff9d88', onDanger: '#3d0b03',
    border: '#3f4630', link: '#93c3df', circle: '#aecb7c', nav: '#0e110a',
    onNav: '#ebe8d6', navMuted: '#a8ad90', navActive: '#2b341f', input: '#2f3723',
    inputBorder: '#9a9983', focus: '#93c3df',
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
