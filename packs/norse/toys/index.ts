// The screens behind the floating button. pack.ts decides which are on, by the same ids.
import type { ToyScreens } from '@toy-kit';
import { BindruneToy } from './bindrune.tsx';
import { HavamalToy } from './havamal.tsx';

const toys: ToyScreens = { havamal: HavamalToy, bindrune: BindruneToy };
export default toys;
