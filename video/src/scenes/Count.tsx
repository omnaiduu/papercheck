import React from "react";
import { C, mix, move, MONO, pop, SANS, window_ } from "../theme";
import { Caption } from "../ui";
import { T } from "../times";

const W = 66;
const H = 80;
const GAP = 30;
const GRID_W = 6 * W + 5 * GAP;
const LEFT = [225, 1920 - 225 - GRID_W];
const TOP = 488;
// which 13 of the 30 are lit: spread out, so it reads as a count and not a block
const LIT = new Set([1, 3, 4, 8, 10, 13, 14, 17, 19, 22, 24, 27, 28]);

/** The one sheet that grows into the end card. */
export const SHEET = { x: LEFT[1] + 2 * (W + GAP) + W / 2, y: TOP + 2 * (H + GAP) + H / 2, s: W / 800 };

const Sheet: React.FC<{ lit: number }> = ({ lit }) => (
  <div style={{ width: W, height: H, borderRadius: 5, background: lit > 0 ? C.problem : "#4a4638", position: "relative", transform: `scale(${1 + Math.sin(lit * Math.PI) * 0.15})` }}>
    {[16, 30, 44, 62].map((y, i) => (
      <div key={y} style={{ position: "absolute", left: 11, width: i === 3 ? W - 22 : W - 30, top: y, height: 5, borderRadius: 3, background: lit > 0 ? "rgba(20,18,11,0.55)" : "#7d776a" }} />
    ))}
  </div>
);

export const Count: React.FC<{ f: number }> = ({ f }) => {
  const out = move(f, T.end - T.count - 8, T.end - T.count + 14);
  return (
    <div style={{ position: "absolute", inset: 0, opacity: 1 - out }}>
      <Caption x={0} y={64} width={1920} align="center" size={92} opacity={window_(f, 22, 400)}>
        Bad ones passed as fine
      </Caption>
      {[0, 1].map((side) => {
        const count = side === 0 ? Math.round(13 * move(f, 42, 84)) : 0;
        let seen = 0;
        return (
          <React.Fragment key={side}>
            <Caption x={LEFT[side]} y={208} size={60} width={GRID_W} align="center" color={side === 0 ? C.muted : C.cream} opacity={pop(f, side === 0 ? 20 : 92, 200)}>
              {side === 0 ? "Model alone" : "With code deciding"}
            </Caption>
            <Caption x={LEFT[side]} y={280} size={160} width={GRID_W} align="center" opacity={pop(f, side === 0 ? 50 : 100, 200)}>
              <span style={{ fontFamily: MONO, color: side === 0 ? C.problem : C.pass, letterSpacing: -4 }}>{count}</span>
              <span style={{ fontFamily: SANS, color: C.muted, fontSize: 72 }}> of 30</span>
            </Caption>
            {Array.from({ length: 30 }, (_, i) => {
              const t = pop(f, (side === 0 ? 14 : 86) + i * 0.5, 20, 160);
              const isLit = side === 0 && LIT.has(i);
              const order = isLit ? seen++ : 0;
              return (
                <div key={i} style={{ position: "absolute", left: LEFT[side] + (i % 6) * (W + GAP), top: TOP + Math.floor(i / 6) * 92, opacity: Math.min(1, t * 1.3), transform: `translateY(${mix(30, 0, t)}px) scale(1)` }}>
                  <Sheet lit={isLit ? move(f, 40 + order * 3, 46 + order * 3) : 0} />
                </div>
              );
            })}
          </React.Fragment>
        );
      })}
      <div style={{ position: "absolute", left: 0, width: 1920, top: 962, textAlign: "center", fontFamily: SANS, fontSize: 48, color: C.muted, opacity: window_(f, 30, 400) }}>
        Our own test: 50 computer-made order sets, 30 bad.
      </div>
    </div>
  );
};
