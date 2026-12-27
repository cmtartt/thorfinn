import { t } from '../lib/text.ts';
import { Empty, Screen } from '../ui/kit.tsx';
export default function NotFound() { return <Screen><Empty title={t('not_found_title')} body={t('not_found')} /></Screen>; }
