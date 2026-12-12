import React from 'react';
import {
  Platform,
  Text as RNText,
  TextInput as RNTextInput,
  StyleSheet,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from 'react-native';

const ANDROID_FONT_SCALE = 0.92;
const ANDROID_MIN_SCALED_SIZE = 10;

function scaleAndroidSize(size: number): number {
  if (size <= ANDROID_MIN_SCALED_SIZE) return size;
  const scaled = Math.round(size * ANDROID_FONT_SCALE * 2) / 2;
  return Math.max(ANDROID_MIN_SCALED_SIZE, scaled);
}

function normalizeAndroidTextStyle(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  if (Platform.OS !== 'android' || !style) return style;

  const flat = StyleSheet.flatten(style);
  if (!flat) return style;

  const hasFontSize = typeof flat.fontSize === 'number';
  const hasLineHeight = typeof flat.lineHeight === 'number';
  if (!hasFontSize && !hasLineHeight) return style;

  const scaledFontSize = hasFontSize ? scaleAndroidSize(flat.fontSize!) : undefined;
  const scaledLineHeight = hasLineHeight
    ? Math.round(
        flat.lineHeight! * (hasFontSize ? scaledFontSize! / flat.fontSize! : ANDROID_FONT_SCALE) * 2
      ) / 2
    : undefined;

  const override: TextStyle = {
    ...(scaledFontSize !== undefined ? { fontSize: scaledFontSize } : {}),
    ...(scaledLineHeight !== undefined ? { lineHeight: scaledLineHeight } : {}),
  };

  return [style, override];
}

export function Text({ allowFontScaling, maxFontSizeMultiplier, style, ...rest }: TextProps) {
  return (
    <RNText
      allowFontScaling={allowFontScaling ?? Platform.OS !== 'android'}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? 1.1}
      style={normalizeAndroidTextStyle(style)}
      {...rest}
    />
  );
}

export function TextInput({
  allowFontScaling,
  maxFontSizeMultiplier,
  style,
  ...rest
}: TextInputProps) {
  return (
    <RNTextInput
      allowFontScaling={allowFontScaling ?? Platform.OS !== 'android'}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? 1.1}
      style={normalizeAndroidTextStyle(style)}
      {...rest}
    />
  );
}
