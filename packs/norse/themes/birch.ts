import type { Theme } from '../../schema.ts';

const theme: Theme = { id: 'birch', label: 'Birch and woad', look: {
  light: {
    background: '#e6e1d8', surface: '#f4f1ea', text: '#22201d', mutedText: '#57514a',
    primary: '#7d3326', onPrimary: '#fdf7ef', danger: '#a81a10', onDanger: '#fff7f2',
    border: '#c3baac', link: '#1d4c78', circle: '#365823', nav: '#1f3a52',
    onNav: '#eef2f3', navMuted: '#b5c6d2', navActive: '#2f5372', input: '#fdfcf9',
    inputBorder: '#756e65', focus: '#1d4c78',
  },
  dark: {
    background: '#141b21', surface: '#1f2930', text: '#e9e4da', mutedText: '#b3aca0',
    primary: '#d8735a', onPrimary: '#200a04', danger: '#ff9d88', onDanger: '#3d0b03',
    border: '#3a464f', link: '#8fc1ea', circle: '#a5c983', nav: '#0d1318',
    onNav: '#e9e4da', navMuted: '#a2adb5', navActive: '#263541', input: '#2b3740',
    inputBorder: '#94999b', focus: '#8fc1ea',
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
