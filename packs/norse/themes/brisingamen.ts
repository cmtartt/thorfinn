import type { Theme } from '../../schema.ts';

// Freyja's necklace: gold and amber, set with garnet and brick.
const theme: Theme = { id: 'brisingamen', label: 'Brisingamen', look: {
  light: {
    background: '#fdeb9e', surface: '#fff6cf', text: '#2e1606', mutedText: '#61390f',
    primary: '#8c1a20', onPrimary: '#fff3d2', danger: '#9f1208', onDanger: '#fff3d2',
    border: '#dfb550', link: '#7f2f14', circle: '#6b4300', nav: '#7a2c1b',
    onNav: '#ffe9ae', navMuted: '#f1c37c', navActive: '#9a4029', input: '#fffdf4',
    inputBorder: '#85683a', focus: '#8c1a20',
  },
  dark: {
    background: '#21140a', surface: '#332110', text: '#fdeabb', mutedText: '#d6b274',
    primary: '#f2b92f', onPrimary: '#2b1600', danger: '#ff9482', onDanger: '#3d0b03',
    border: '#664319', link: '#ffbf5e', circle: '#f39a78', nav: '#4d1a10',
    onNav: '#ffe7ab', navMuted: '#e3b06c', navActive: '#762d1c', input: '#442d15',
    inputBorder: '#b0905a', focus: '#f2b92f',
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
