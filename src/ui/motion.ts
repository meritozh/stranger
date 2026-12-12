import { createMotion, LayoutAnimation, reduceMotion } from "nsh";
import type { Motion } from "nsh";

export const MOTION = {
  instant: 120,
  fast: 180,
  base: 240,
  slow: 340,
} as const;

/** Triggers a native UI-thread layout animation for the next state commit, honoring reduceMotion(). */
export function animateLayout(kind: "ease" | "spring" = "ease") {
  if (reduceMotion()) return;
  if (kind === "spring") {
    LayoutAnimation.spring();
  } else {
    LayoutAnimation.easeInEaseOut();
  }
}

/** Creates a subtle Apple-style entrance motion (fade + small upward settle), instant when reduceMotion() is enabled. */
export function createEntranceMotion(distance = 6, duration: number = MOTION.fast): Motion {
  if (reduceMotion()) {
    return createMotion({ initial: { opacity: 1, translateY: 0 } });
  }
  return createMotion({
    enter: {
      duration,
      easing: "easeOut",
      keyframes: [
        { offset: 0, opacity: 0, translateY: distance },
        { offset: 1, opacity: 1, translateY: 0 },
      ],
    },
  });
}

/** Creates a modal / HUD reveal motion (gentle scale + fade), instant when reduceMotion() is enabled. */
export function createRevealMotion(duration: number = MOTION.base): Motion {
  if (reduceMotion()) {
    return createMotion({ initial: { opacity: 1, scale: 1 } });
  }
  return createMotion({
    enter: {
      duration,
      easing: "easeOut",
      keyframes: [
        { offset: 0, opacity: 0, scale: 0.97, translateY: 6 },
        { offset: 1, opacity: 1, scale: 1, translateY: 0 },
      ],
    },
  });
}