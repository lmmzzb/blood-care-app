import React from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

interface KeyboardModalContainerProps {
  children: React.ReactNode;
  onBackdropPress?: () => void;
  overlayStyle?: StyleProp<ViewStyle>;
}

/**
 * Shared modal overlay wrapper that avoids software keyboards on iOS and Android
 * and optionally dismisses the keyboard and modal when tapping the backdrop.
 */
export function KeyboardModalContainer({
  children,
  onBackdropPress,
  overlayStyle,
}: KeyboardModalContainerProps) {
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.overlay, overlayStyle]}>
      {onBackdropPress ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            Keyboard.dismiss();
            onBackdropPress();
          }}
        />
      ) : null}
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
});
