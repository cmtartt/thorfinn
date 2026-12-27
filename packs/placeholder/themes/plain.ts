import type { Theme } from '../../schema.ts';

const theme: Theme = { id: 'plain', label: 'Plain', look: {
  light: {
    background: '#ffffff', surface: '#f4f4f4', text: '#1a1a1a', mutedText: '#595959',
    primary: '#1f5fbf', onPrimary: '#ffffff', danger: '#b3261e', onDanger: '#ffffff', border: '#d0d0d0',
    link: '#1f5fbf', circle: '#2e6b3a', nav: '#f4f4f4', onNav: '#1a1a1a', navMuted: '#595959', navActive: '#e0e0e0',
    input: '#ffffff', inputBorder: '#767676', focus: '#1f5fbf',
  },
  dark: {
    background: '#121212', surface: '#1e1e1e', text: '#f0f0f0', mutedText: '#b0b0b0',
    primary: '#9ec1ff', onPrimary: '#10233f', danger: '#ffb4ab', onDanger: '#4a0a06', border: '#3a3a3a',
    link: '#9ec1ff', circle: '#8fd19e', nav: '#1e1e1e', onNav: '#f0f0f0', navMuted: '#b0b0b0', navActive: '#333333',
    input: '#2a2a2a', inputBorder: '#9a9a9a', focus: '#9ec1ff',
  },
  fonts: { heading: 'System', body: 'System' }, cornerRadius: 8, spacingUnit: 4,
  accents: [{ id: 'blue', label: 'Blue', light: '#1f5fbf', dark: '#9ec1ff' }, { id: 'green', label: 'Green', light: '#2e6b3a', dark: '#8fd19e' }],
} };
export default theme;
