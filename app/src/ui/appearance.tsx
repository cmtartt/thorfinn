import { View } from 'react-native';
import { SIZES, themeChoices, useAppearance, type TextSize } from '../lib/look.tsx';
import { t } from '../lib/text.ts';
import { Dropdown, space, Txt } from './kit.tsx';

/** Theme, light or dark, and text size. Each change shows at once. */
export function Appearance({ note }: { note: string }) {
  const { theme, mode, size, choose } = useAppearance();
  return (
    <View style={{ gap: space.m }}>
      <Txt kind="heading">{t('appearance')}</Txt>
      {themeChoices.length > 1 ? <Dropdown label={t('theme')} value={theme} onChange={(v) => choose({ theme: v })} options={themeChoices} /> : null}
      <Dropdown label={t('mode')} value={mode} onChange={(v) => choose({ mode: v })} options={[['auto', t('mode_auto')], ['light', t('mode_light')], ['dark', t('mode_dark')]]} />
      <Dropdown label={t('text_size')} value={size} onChange={(v) => choose({ size: v })} options={(Object.keys(SIZES) as TextSize[]).map((s) => [s, t(`size_${s}`)])} />
      <Txt kind="small" tone="mutedText">{note}</Txt>
    </View>
  );
}
