// What a site pack's toys may use: the same pieces as the rest of the app, so they follow the theme and text size.
import type { ComponentType } from 'react';

export { Pressable, View } from 'react-native';
export { Button, Dropdown, Field, Row, space, Txt } from './kit.tsx';
export { CopyText } from './toys.tsx';
export interface ToyProps {
  /** Closes the toy and puts this text into a new post, for the person to look over. */
  post: (text: string) => void;
}
export type ToyScreens = Record<string, ComponentType<ToyProps>>;
