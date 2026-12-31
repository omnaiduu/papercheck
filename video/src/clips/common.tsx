import React from "react";
import { interpolate } from "remotion";
import { C, clamp, mix, SANS } from "../theme";
import { GRAIN } from "../Paper";

export type Line = { from: number; to: number; text: React.ReactNode };

/**
 * One headline at a time, always in the same place. The first one is already there in the first
 * frame and comes back in the last frames, so the loop has no jump.
 */
export const Headlines: React.FC<{ f: number; end: number; lines: Line[]; x: number; y: number; width: number; size: number; align?: "left" | "center" }> = ({
  f, end, lines, x, y, width, size, align = "center",
}) => (
  <>
    {lines.map((l, i) => {
      const fadeIn = i === 0 ? 1 : interpolate(f, [l.from + 4, l.from + 12], [0, 1], clamp);
      let o = Math.min(fadeIn, interpolate(f, [l.to - 4, l.to + 3], [1, 0], clamp));
      if (i === 0) o = Math.max(o, interpolate(f, [end - 10, end - 1], [0, 1], clamp));
      return o <= 0 ? null : (
        <div key={i} style={{ position: "absolute", left: x, top: y, width, textAlign: align, fontFamily: SANS, fontWeight: 500, fontSize: size, lineHeight: 1.1, letterSpacing: size * -0.03, color: C.cream, opacity: o, transform: `translateY(${i === 0 ? 0 : mix(20, 0, fadeIn)}px)`, whiteSpace: "pre" }}>
          {l.text}
        </div>
      );
    })}
  </>
);

export const Em: React.FC<{ children: React.ReactNode }> = ({ children }) => <span style={{ color: C.ember }}>{children}</span>;

export const Sheet: React.FC<{ x: number; y: number; w: number; h: number; rz?: number; opacity?: number; flat?: boolean; children?: React.ReactNode }> = ({ x, y, w, h, rz = 0, opacity = 1, flat, children }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, background: `${GRAIN}, ${C.paper}`, borderRadius: flat ? 0 : 10, transform: `rotate(${rz}deg)`, opacity, color: C.ink, fontFamily: SANS, boxShadow: flat ? "none" : "0 40px 80px rgba(0,0,0,0.5), 0 8px 24px rgba(0,0,0,0.4)", overflow: "hidden" }}>
    {children}
  </div>
);

/** Text placed inside its parent. */
export const At: React.FC<{ x: number; y: number; w?: number; size: number; weight?: number; color?: string; align?: "left" | "center" | "right"; font?: string; opacity?: number; children: React.ReactNode }> = ({
  x, y, w, size, weight = 400, color, align = "left", font, opacity = 1, children,
}) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, textAlign: align, fontSize: size, fontWeight: weight, color, fontFamily: font, opacity, lineHeight: 1.15, whiteSpace: "pre", fontVariantNumeric: "tabular-nums" }}>
    {children}
  </div>
);

/** Four ember corners, heavy enough to see on a phone. */
export const Frame: React.FC<{ x: number; y: number; w: number; h: number; opacity?: number; thick?: number; color?: string; tint?: number }> = ({ x, y, w, h, opacity = 1, thick = 9, color = C.ember, tint = 0.14 }) => {
  const arm = Math.min(34, h * 0.45);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, opacity, background: `rgba(255,106,42,${tint})` }}>
      {(["top", "bottom"] as const).map((v) =>
        (["left", "right"] as const).map((s) => (
          <div key={v + s} style={{ position: "absolute", [v]: 0, [s]: 0, width: arm, height: arm, borderStyle: "solid", borderColor: color, borderWidth: 0, [v === "top" ? "borderTopWidth" : "borderBottomWidth"]: thick, [s === "left" ? "borderLeftWidth" : "borderRightWidth"]: thick }} />
        )),
      )}
    </div>
  );
};

/** A finger's tap. */
export const Tap: React.FC<{ f: number; at: number; x: number; y: number }> = ({ f, at, x, y }) => {
  const o = Math.min(interpolate(f, [at - 12, at - 4], [0, 1], clamp), interpolate(f, [at + 8, at + 14], [1, 0], clamp));
  if (o <= 0) return null;
  const come = interpolate(f, [at - 12, at], [1, 0], clamp);
  const press = f >= at && f < at + 7;
  return <div style={{ position: "absolute", left: x - 45 + come * 60, top: y - 45 + come * 80, width: 90, height: 90, borderRadius: 99, background: "rgba(239,236,230,0.35)", border: "4px solid rgba(239,236,230,0.9)", opacity: o, transform: `scale(${press ? 0.72 : 1})` }} />;
};

export const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: "absolute", inset: 0, background: C.bg, overflow: "hidden", fontFamily: SANS }}>{children}</div>
);
