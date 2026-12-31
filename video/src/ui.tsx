import React from "react";
import { C, MONO, SANS } from "./theme";

export const Caption: React.FC<{ x: number; y: number; size?: number; opacity: number; lift?: number; color?: string; align?: "left" | "center"; children: React.ReactNode; width?: number }> = ({
  x, y, size = 100, opacity, lift = 0, color = C.cream, align = "left", children, width,
}) => (
  <div style={{ position: "absolute", left: x, top: y, width, textAlign: align, fontFamily: SANS, fontSize: size, lineHeight: 1.08, letterSpacing: size * -0.032, color, opacity, transform: `translateY(${lift}px)`, whiteSpace: "pre" }}>
    {children}
  </div>
);

export type Verdict = "pass" | "problem" | "unsure";
export const VERDICT = {
  pass: { label: "Pass", color: C.pass },
  problem: { label: "Problem", color: C.problem },
  unsure: { label: "Not sure", color: C.unsure },
};

export const Mark: React.FC<{ kind: Verdict; size: number }> = ({ kind, size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={VERDICT[kind].color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    {kind === "pass" ? <path d="M4 12.5 9.5 18 20 6.5" /> : null}
    {kind === "problem" ? <path d="M6 6l12 12M18 6 6 18" /> : null}
    {kind === "unsure" ? <><path d="M8.5 8.5a3.6 3.6 0 1 1 5.2 3.2c-1.1.6-1.7 1.3-1.7 2.5" /><path d="M12 19.2v.1" /></> : null}
  </svg>
);

export const Pill: React.FC<{ kind: Verdict; size?: number }> = ({ kind, size = 64 }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: size * 0.3, padding: `${size * 0.22}px ${size * 0.55}px`, borderRadius: 999, border: `3px solid ${VERDICT[kind].color}`, background: `color-mix(in srgb, ${VERDICT[kind].color} 16%, ${C.bg})`, color: VERDICT[kind].color, fontFamily: SANS, fontWeight: 500, fontSize: size, lineHeight: 1.1, whiteSpace: "nowrap" }}>
    <Mark kind={kind} size={size * 0.9} />
    {VERDICT[kind].label}
  </div>
);

export const Value: React.FC<{ name: string; value: string; size?: number; width?: number }> = ({ name, value, size = 52, width }) => (
  <div style={{ width, display: "inline-block", boxSizing: "border-box", padding: `${size * 0.22}px ${size * 0.5}px ${size * 0.3}px`, borderRadius: 18, border: `2px solid ${C.ember}`, background: "#2a1b10", whiteSpace: "nowrap" }}>
    <div style={{ fontFamily: SANS, fontSize: size * 0.6, color: C.muted, lineHeight: 1.3 }}>{name}</div>
    <div style={{ fontFamily: MONO, fontSize: size, color: C.cream, lineHeight: 1.2 }}>{value}</div>
  </div>
);

export const Logo: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={C.ember} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
    <path d="m9 14 2 2 4-4" />
  </svg>
);
