import type { ReactNode } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useDevtools, useTimeScrub } from './hooks.js';
import { useLoopRefresh } from './use-loop-refresh.js';

/**
 * DevtoolsHUD — compact native overlay. Shows buffer depth + pause/step/resume
 * buttons. No-op on web (renders `null`), and when the provider's config sets
 * `enabledOnNative: false`.
 *
 * The buffer depth refreshes a few times per second while the loop runs, and
 * after each button press. The step button only raises the scrubber's step
 * flag: the host advances the frame (see `TimeScrubber.consumeStep`).
 */
export function DevtoolsHUD(): ReactNode {
  if (Platform.OS === 'web') return null;
  return <HUDBody />;
}

function HUDBody(): ReactNode {
  const { buffer, enabled, loop } = useDevtools();
  const scrub = useTimeScrub();
  const refresh = useLoopRefresh(loop, enabled !== false);
  if (enabled === false) return null;
  const thenRefresh = (action: () => void) => (): void => {
    action();
    refresh();
  };

  return (
    <View
      style={{
        position: 'absolute',
        bottom: 16,
        right: 16,
        flexDirection: 'row',
        alignItems: 'center',
        padding: 6,
        backgroundColor: 'rgba(0,0,0,0.75)',
        borderRadius: 4,
      }}
    >
      <Text style={{ color: '#fff', marginRight: 8 }}>
        {buffer.length}/{buffer.size}
      </Text>
      <HudButton label="||" onPress={thenRefresh(scrub.pause)} />
      <HudButton label=">|" onPress={thenRefresh(scrub.step)} />
      <HudButton label=">" onPress={thenRefresh(scrub.resume)} />
    </View>
  );
}

function HudButton({ label, onPress }: { label: string; onPress: () => void }): ReactNode {
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 6,
        paddingVertical: 2,
        marginLeft: 4,
        backgroundColor: '#444',
        borderRadius: 2,
      }}
    >
      <Text style={{ color: '#fff' }}>{label}</Text>
    </Pressable>
  );
}
