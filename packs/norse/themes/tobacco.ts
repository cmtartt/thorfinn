import type { Theme } from '../../schema.ts';

// A leather chair, cured leaf, walnut shelves, green baize and a brass lamp.
const theme: Theme = { id: 'tobacco', label: 'Pipe tobacco', look: {
  light: {
    background: '#d9c8ab', surface: '#ece0c8', text: '#2a1a10', mutedText: '#5a4229',
    primary: '#264a3a', onPrimary: '#f6f0e0', danger: '#a01a10', onDanger: '#fff5ea',
    border: '#b49b73', link: '#27436b', circle: '#34552f', nav: '#4a1f1c',
    onNav: '#f5e6cd', navMuted: '#d9b98f', navActive: '#6d3530', input: '#fbf5e6',
    inputBorder: '#75654f', focus: '#264a3a',
  },
  dark: {
    background: '#1f1512', surface: '#2e201a', text: '#f0e1c6', mutedText: '#c3aa86',
    primary: '#d0a14d', onPrimary: '#231503', danger: '#ff9d88', onDanger: '#3d0b03',
    border: '#513a2c', link: '#9dbbe0', circle: '#9fc79a', nav: '#35130f',
    onNav: '#f3e2c6', navMuted: '#cfad84', navActive: '#57261f', input: '#3d2c23',
    inputBorder: '#a59077', focus: '#d0a14d',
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
