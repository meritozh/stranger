import { platform } from "nsh";
import { Haptics, isAvailable as mobileAvailable } from "nsh/mobile";

export const MOBILE_TAB_BAR_CLEARANCE = 88;

/** Plays native selection haptic feedback on mobile devices without failing in headless/desktop hosts. */
export function triggerSelectionHaptic() {
  if (!mobileAvailable) return;
  try {
    Haptics.selection();
  } catch {
    // Ignore on hosts without haptic hardware
  }
}

/** Bottom scroll content padding so mobile content clears the floating native TabBar + home indicator. */
export function mobileScrollBottomPadding(bottomInset: number): number {
  return platform.desktop ? 40 : bottomInset + 96;
}

/** Bottom scrollbar inset so scroll indicators stay above the floating native TabBar. */
export function mobileScrollbarBottomInset(bottomInset: number): number {
  return platform.desktop ? 0 : bottomInset + 72;
}

/** Bottom offset for ToastBanner so HUD toasts hover cleanly above the mobile TabBar. */
export function mobileToastBottomOffset(bottomInset: number): number {
  return platform.desktop ? 24 : bottomInset + 84;
}

/** Groups items into 2-item rows for mathematically aligned 2-column grids on mobile. */
export function chunkPairs<T>(items: readonly T[]): Array<[T, T | null]> {
  const pairs: Array<[T, T | null]> = [];
  for (let i = 0; i < items.length; i += 2) {
    pairs.push([items[i], items[i + 1] ?? null]);
  }
  return pairs;
}
