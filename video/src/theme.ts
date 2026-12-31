import { Easing, interpolate, spring } from "remotion";

export const C = {
  bg: "#14120b",
  panel: "#1c1a12",
  line: "#332f24",
  cream: "#efece6",
  muted: "#9d988b",
  ember: "#ff6a2a",
  pass: "#5cb37a",
  unsure: "#dda63f",
  problem: "#e0594d",
  paper: "#f6f3ec",
  ink: "#23211c",
};

export const SANS = "Geist, sans-serif";
export const MONO = "'Geist Mono', monospace";

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0 to 1 between two frames, eased for a camera move. */
export const move = (f: number, from: number, to: number) =>
  interpolate(f, [from, to], [0, 1], { ...clamp, easing: Easing.bezier(0.65, 0, 0.2, 1) });

/** A spring with very little bounce. */
export const pop = (f: number, at: number, damping = 18, stiffness = 130) =>
  spring({ frame: f - at, fps: 30, config: { damping, stiffness, mass: 0.8 } });

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Fade in at `from`, fade out ending at `to`. */
export const window_ = (f: number, from: number, to: number, d = 10) =>
  Math.min(interpolate(f, [from, from + d], [0, 1], clamp), interpolate(f, [to - d, to], [1, 0], clamp));
