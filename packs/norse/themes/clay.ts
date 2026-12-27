import type { Theme } from '../../schema.ts';

const theme: Theme = { id: 'clay', label: 'Red clay', look: {
  light: {
    background: '#e3cdb8', surface: '#f1e2d2', text: '#2d1a12', mutedText: '#614233',
    primary: '#1f4e6e', onPrimary: '#f6f4ee', danger: '#a31309', onDanger: '#fff5ec',
    border: '#c4a084', link: '#1b4768', circle: '#3b511e', nav: '#6b2c1d',
    onNav: '#fbeadb', navMuted: '#e6c0a8', navActive: '#8a4030', input: '#fdf7f0',
    inputBorder: '#7a655a', focus: '#1b4768',
  },
  dark: {
    background: '#21130d', surface: '#301d15', text: '#f4e2d2', mutedText: '#cbaa94',
    primary: '#7fb4d6', onPrimary: '#06202f', danger: '#ff9d88', onDanger: '#3d0b03',
    border: '#573a2b', link: '#97c4e3', circle: '#b3c678', nav: '#451b11',
    onNav: '#f8e4d4', navMuted: '#dcae95', navActive: '#6b2f21', input: '#40291e',
    inputBorder: '#ab9689', focus: '#97c4e3',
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
