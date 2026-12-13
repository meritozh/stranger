import {
  Animated,
  createAnimatedValue,
  effect,
  PanResponder,
  platform,
  reduceMotion,
  signal,
  Text,
  View,
} from "nsh";
import type { JSX } from "nsh";
import { triggerSelectionHaptic } from "./layout";

const TRACK_W = platform.desktop ? 50 : 52;
const TRACK_H = platform.desktop ? 26 : 30;
const INSET = 2;
const KNOB_W = platform.desktop ? 28 : 30;
const KNOB_H = platform.desktop ? 22 : 26;
const TRAVEL = TRACK_W - INSET * 2 - KNOB_W; // 18pt

/**
 * Apple macOS 27 / iOS 27 Liquid Glass Toggle Switch:
 * - Sleek elongated capsule knob (28×22pt in 50×26pt track, exact 2pt inset).
 * - Native UI-thread Animated.spring glide across the track.
 * - On press or drag, the white knob dissolves into a clear refractive
 *   NSGlassEffectView / UIGlassEffect lens ("clear interactive") and swells smoothly.
 * - Supports tap, click-and-drag across the track, and keyboard Space/Enter.
 */
export function ToggleSwitch(props: {
  checked: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  const translateX = createAnimatedValue(props.checked ? TRAVEL : 0);
  const lensScale = createAnimatedValue(1);
  const solidOpacity = createAnimatedValue(1);
  const dragging = signal(false);

  let dragStartX = 0;
  let moved = false;

  // Keep spring position synced whenever controlled `checked` changes
  effect(() => {
    const target = props.checked ? TRAVEL : 0;
    if (dragging()) return;
    if (reduceMotion()) {
      translateX.set(target);
    } else {
      Animated.spring(translateX, {
        toValue: target,
        stiffness: 420,
        damping: 28,
        mass: 0.9,
      }).start();
    }
  });

  const enterGlassLens = () => {
    if (reduceMotion()) return;
    Animated.parallel([
      Animated.spring(lensScale, { toValue: 1.18, stiffness: 460, damping: 24 }),
      Animated.timing(solidOpacity, { toValue: 0.14, duration: 130 }),
    ]).start();
  };

  const exitGlassLens = () => {
    if (reduceMotion()) {
      lensScale.set(1);
      solidOpacity.set(1);
      return;
    }
    Animated.parallel([
      Animated.spring(lensScale, { toValue: 1, stiffness: 420, damping: 26 }),
      Animated.timing(solidOpacity, { toValue: 1, duration: 180 }),
    ]).start();
  };

  const snapTo = (nextChecked: boolean) => {
    const target = nextChecked ? TRAVEL : 0;
    if (reduceMotion()) {
      translateX.set(target);
    } else {
      Animated.spring(translateX, {
        toValue: target,
        stiffness: 420,
        damping: 28,
        mass: 0.9,
      }).start();
    }
  };

  const pan = PanResponder.create({
    // Let vertical scroll gestures pass through to parent <Scroll>; only capture clearly horizontal drags.
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) =>
      !props.disabled && Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => {
      if (props.disabled) return;
      moved = false;
      dragStartX = props.checked ? TRAVEL : 0;
      dragging.set(true);
      enterGlassLens();
    },
    onPanResponderMove: (_e, g) => {
      if (props.disabled) return;
      if (Math.abs(g.dx) > 3) moved = true;
      const next = Math.max(0, Math.min(TRAVEL, dragStartX + g.dx));
      translateX.set(next);
    },
    onPanResponderRelease: (_e, g) => {
      dragging.set(false);
      exitGlassLens();
      if (props.disabled) return;
      const nextChecked = moved
        ? dragStartX + g.dx >= TRAVEL / 2
        : !props.checked;
      snapTo(nextChecked);
      if (nextChecked !== props.checked) {
        triggerSelectionHaptic();
        props.onChange(nextChecked);
      }
    },
    onPanResponderTerminate: () => {
      dragging.set(false);
      exitGlassLens();
      snapTo(props.checked);
    },
  });

  const handlePress = () => {
    if (props.disabled) return;
    const next = !props.checked;
    triggerSelectionHaptic();
    snapTo(next);
    props.onChange(next);
  };

  return (
    <View class={platform.desktop ? "" : "min-h-[44px] justify-center"}>
      <View
        role="switch"
        focusable={!props.disabled}
        accessibilityLabel={props.accessibilityLabel}
        accessibilityState={{ checked: props.checked, disabled: props.disabled }}
        onPress={handlePress}
        {...pan.panHandlers}
        style={{ width: TRACK_W, height: TRACK_H, padding: INSET }}
        class={`rounded-full justify-center transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring ${
          props.disabled ? "opacity-45" : ""
        } ${props.checked ? "bg-success" : "bg-muted-foreground/30"}`}
      >
        {/* Liquid Glass Morphing Capsule Knob */}
        <View
          style={{
            width: KNOB_W,
            height: KNOB_H,
            borderRadius: KNOB_H / 2,
            glassEffect: "clear interactive",
            backdropFilter: "blur(10px)",
            transform: [
              { translateX },
              { scale: lensScale },
            ],
          }}
          class="shadow-sm overflow-hidden"
        >
          {/* Crisp white resting shell that dissolves to reveal pure clear Liquid Glass on press/drag */}
          <View
            style={{ opacity: solidOpacity }}
            class="flex-1 rounded-full bg-primary-foreground"
          />
        </View>
      </View>
    </View>
  );
}

export function ToggleRow(props: {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  extra?: JSX.Element;
}) {
  return (
    <View class={`flex-row items-center justify-between gap-4 ${platform.desktop ? "py-2.5" : "py-3"}`}>
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2">
          <Text
            class={`${platform.desktop ? "text-[13px]" : "text-[15px]"} font-medium text-foreground`}
          >
            {props.title}
          </Text>
          <If when={props.extra}>{props.extra}</If>
        </View>
        <If when={props.description}>
          <Text class={`${platform.desktop ? "text-xs" : "text-[13px]"} text-muted-foreground`}>
            {props.description}
          </Text>
        </If>
      </View>
      <ToggleSwitch
        checked={props.checked}
        disabled={props.disabled}
        accessibilityLabel={props.title}
        onChange={props.onChange}
      />
    </View>
  );
}