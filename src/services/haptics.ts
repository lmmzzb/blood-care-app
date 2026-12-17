import { requireOptionalNativeModule } from 'expo';
import * as Haptics from 'expo-haptics';
import { Platform, Vibration } from 'react-native';

const hasNativeExpoHaptics =
  Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('ExpoHaptics'));

/**
 * Triggers a crisp, subtle picker-tick haptic feedback when crossing wheel slots
 * or tapping calendar/time options (Apple Clock style on iOS, CLOCK_TICK on Android).
 */
export function triggerPickerTickHaptic(): void {
  if (Platform.OS === 'web') return;

  if (hasNativeExpoHaptics) {
    if (Platform.OS === 'android') {
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick).catch(
        () => undefined
      );
    } else {
      void Haptics.selectionAsync().catch(() => undefined);
    }
    return;
  }

  // Fallback for an older Android build that hasn't re-linked native modules yet.
  // Skip RN Vibration on iOS because iOS Vibration.vibrate() produces a fixed ~400ms buzz.
  if (Platform.OS === 'android') {
    try {
      Vibration.vibrate(8);
    } catch {
      // ignore if vibrator permission or hardware is unavailable
    }
  }
}
