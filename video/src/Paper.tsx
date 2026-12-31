import React from "react";
import { C, SANS } from "./theme";

export const PW = 800;
export const PH = 1040;

export type Doc = {
  title: string;
  numberLabel: string;
  number: string;
  date: string;
  to: string;
  lines: [string, string][];
  total: string;
  foot: string;
  stain?: boolean;
};

export const BILL: Doc = {
  title: "INVOICE",
  numberLabel: "Invoice number",
  number: "INV-1077",
  date: "2 December 2026",
  to: "Oakwell School",
  lines: [["Floor sander, 3 days", "9,600.00"], ["Dust bags", "700.00"]],
  total: "10,300.00",
  foot: "Please pay within 14 days.",
};

export const QUOTE: Doc = {
  title: "QUOTATION",
  numberLabel: "Quote number",
  number: "Q-2087",
  date: "10 December 2026",
  to: "Harrow Farm",
  lines: [["Wood chipper, 2 days", "14,000.00"], ["Delivery", "2,500.00"]],
  total: "16,500.00",
  foot: "Prices held for 30 days.",
};

export const STAINED: Doc = {
  title: "INVOICE",
  numberLabel: "Invoice number",
  number: "INV-1079",
  date: "5 December 2026",
  to: "Harrow Farm",
  lines: [["Post driver, 1 day", "7,000.00"], ["Delivery", "2,500.00"]],
  total: "9,500.00",
  foot: "Please pay within 14 days.",
  stain: true,
};

/** Where the values sit on the page, for reading frames and flying chips. */
export const AT = {
  number: { x: 340, y: 338, w: 250, h: 58 },
  total: { x: 500, y: 808, w: 252, h: 64 },
  title: { x: 52, y: 214, w: 470, h: 80 },
};

const T: React.FC<{ x?: number; r?: number; y: number; size: number; w?: number; color?: string; children: React.ReactNode; spacing?: number }> = ({
  x, r, y, size, w = 400, color = C.ink, children, spacing = 0,
}) => (
  <div style={{ position: "absolute", left: x, right: r, top: y, fontSize: size, fontWeight: w, color, lineHeight: 1.2, letterSpacing: spacing, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
    {children}
  </div>
);

const Rule: React.FC<{ y: number; h?: number; color?: string }> = ({ y, h = 2, color = "#d5d0c4" }) => (
  <div style={{ position: "absolute", left: 64, right: 64, top: y, height: h, background: color }} />
);

export const GRAIN = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' stitchTiles='stitch'/></filter><rect width='240' height='240' filter='url(%23n)' opacity='0.09'/></svg>")`;

const BLOB = "M55 70C70 30 120 44 150 26c34-20 70 6 108 4 46-2 92 22 88 62-3 30-34 34-42 58-10 30-52 46-86 36-30-9-44 22-86 18-40-4-42-34-68-44-30-12-20-60-9-90Z";

const Stain: React.FC = () => (
  <svg style={{ position: "absolute", left: 318, top: 282 }} width={320} height={160} viewBox="0 0 380 220" preserveAspectRatio="none">
    <path d={BLOB} fill="#94693f" />
    <path d={BLOB} fill="none" stroke="#5e3b1c" strokeWidth="7" opacity="0.8" />
    <path d={BLOB} fill="#6f4a27" opacity="0.55" transform="translate(30 20) scale(0.8)" />
    <path d={BLOB} fill="none" stroke="#5e3b1c" strokeWidth="4" opacity="0.35" transform="translate(-14 -12) scale(1.08)" />
    <circle cx="362" cy="176" r="10" fill="#94693f" />
    <circle cx="344" cy="200" r="5" fill="#94693f" />
    <circle cx="26" cy="160" r="7" fill="#94693f" />
  </svg>
);

export const Paper: React.FC<{ doc: Doc; children?: React.ReactNode }> = ({ doc, children }) => (
  <div style={{ position: "relative", width: PW, height: PH, background: `${GRAIN}, ${C.paper}`, borderRadius: 6, fontFamily: SANS, boxShadow: "0 60px 120px rgba(0,0,0,0.55), 0 12px 30px rgba(0,0,0,0.4)", overflow: "hidden" }}>
    <T x={64} y={64} size={46} w={700} spacing={-1}>Fernhill Tool Hire</T>
    <T x={64} y={126} size={26} color="#6d695e">14 Quarry Lane, Aldermoor</T>
    <Rule y={182} />
    <T x={64} y={220} size={58} w={700} color="#1f2a4d" spacing={2}>{doc.title}</T>
    {([[doc.numberLabel, doc.number], ["Date", doc.date], ["To", doc.to]] as const).map(([k, v], i) => (
      <React.Fragment key={k}>
        <T x={64} y={350 + i * 56} size={28} w={500} color="#6d695e">{k}</T>
        <T x={358} y={346 + i * 56} size={34} w={500}>{v}</T>
      </React.Fragment>
    ))}
    <T x={64} y={560} size={26} w={700}>Description</T>
    <T r={64} y={560} size={26} w={700}>Amount</T>
    <Rule y={606} />
    {doc.lines.map(([item, amount], i) => (
      <React.Fragment key={item}>
        <T x={64} y={636 + i * 58} size={32}>{item}</T>
        <T r={64} y={636 + i * 58} size={32}>{amount}</T>
      </React.Fragment>
    ))}
    <Rule y={782} h={3} color={C.ink} />
    <T x={64} y={816} size={42} w={700}>Total</T>
    <T r={64} y={814} size={46} w={700}>{doc.total}</T>
    <T x={64} y={966} size={22} color="#8b867a">{doc.foot}</T>
    {doc.stain ? <Stain /> : null}
    {children}
  </div>
);

export type Pose = { x: number; y: number; s: number; rx?: number; ry?: number; rz?: number };

/** Places a paper by the screen position of its centre. */
export const Placed: React.FC<{ pose: Pose; opacity?: number; children: React.ReactNode }> = ({ pose, opacity = 1, children }) => (
  <div style={{ position: "absolute", left: pose.x - PW / 2, top: pose.y - PH / 2, width: PW, height: PH, opacity, transform: `perspective(2600px) scale(${pose.s}) rotateX(${pose.rx ?? 0}deg) rotateY(${pose.ry ?? 0}deg) rotate(${pose.rz ?? 0}deg)` }}>
    {children}
  </div>
);

/** Screen point of a paper point, for a pose without tilt. */
export const onScreen = (pose: Pose, ux: number, uy: number) => ({ x: pose.x + (ux - PW / 2) * pose.s, y: pose.y + (uy - PH / 2) * pose.s });

/** Four ember corners around a value being read. `t` from 0 to 1 draws them in. */
export const Reading: React.FC<{ box: { x: number; y: number; w: number; h: number }; t: number; opacity?: number }> = ({ box, t, opacity = 1 }) => {
  if (t <= 0) return null;
  const pad = 34 * (1 - t);
  const corner = (v: "top" | "bottom", h: "left" | "right") => (
    <div style={{ position: "absolute", [v]: 0, [h]: 0, width: 24, height: 24, borderStyle: "solid", borderColor: C.ember, borderWidth: 0, [v === "top" ? "borderTopWidth" : "borderBottomWidth"]: 6, [h === "left" ? "borderLeftWidth" : "borderRightWidth"]: 6 }} />
  );
  return (
    <div style={{ position: "absolute", left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, opacity: opacity * Math.min(1, t * 2), background: "rgba(255,106,42,0.12)" }}>
      {corner("top", "left")}
      {corner("top", "right")}
      {corner("bottom", "left")}
      {corner("bottom", "right")}
    </div>
  );
};
