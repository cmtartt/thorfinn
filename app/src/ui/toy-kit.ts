// What a site pack's toys may use: the same pieces as the rest of the app, so they follow the theme and text size.
import type { ComponentType } from 'react';

export { PanResponder, Platform, Pressable, useWindowDimensions, View } from 'react-native';
export { Circle, Line, Path, Svg } from 'react-native-svg';
export { Button, Confirm, Dropdown, Field, Icon, Row, space, Txt, useColors, useRadius, useWide, type IconName } from './kit.tsx';
export { CopyText, OpenText, SaveDrawing, SaveText } from './toys.tsx';
export interface ToyProps {
  /** Closes the toy and puts this text into a new post, for the person to look over. */
  post: (text: string) => void;
}
export type ToyScreens = Record<string, ComponentType<ToyProps>>;
