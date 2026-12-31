import React from "react";
import { interpolate } from "remotion";
import { C, clamp, mix, move, MONO, pop, SANS } from "../theme";
import { AT, BILL, Paper, Placed, Pose, QUOTE, Reading, STAINED } from "../Paper";
import { Pill, Verdict } from "../ui";
import { HEART_PAPER } from "./Heart";
import { T } from "../times";

export const SLOTS: Pose[] = [0, 1, 2].map((i) => ({ x: 340 + i * 620, y: 492, s: 0.58 }));
// each arrives a little large over its own place, so no paper ever covers another
const NEAR = (i: number): Pose => ({ x: SLOTS[i].x, y: 492, s: 0.61, ry: -5, rx: 2 });

const PAPERS: { doc: typeof BILL; at: number; kind: Verdict; why: string }[] = [
  { doc: BILL, at: 0, kind: "pass", why: "every check passed" },
  { doc: QUOTE, at: 84, kind: "problem", why: "no INV- number" },
  { doc: STAINED, at: 168, kind: "unsure", why: "a person looks" },
];

const blend = (a: Pose, b: Pose, t: number): Pose => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  s: mix(a.s, b.s, t),
  rx: mix(a.rx ?? 0, b.rx ?? 0, t),
  ry: mix(a.ry ?? 0, b.ry ?? 0, t),
  rz: mix(a.rz ?? 0, b.rz ?? 0, t),
});

export const Three: React.FC<{ f: number }> = ({ f }) => {
  const rule = move(f, 0, 22);
  const leave = move(f, T.count - T.three - 4, T.count - T.three + 24);
  return (
    <>
      <div style={{ position: "absolute", left: 0, right: 0, top: 32, display: "flex", justifyContent: "center", opacity: rule * (1 - Math.min(1, leave * 2.2)), transform: `translateY(${(1 - rule) * 60}px)` }}>
        <div style={{ display: "flex", gap: 34, alignItems: "center", border: `2px solid ${C.line}`, background: C.panel, borderRadius: 24, padding: "24px 46px", fontFamily: MONO, fontSize: 46, color: C.cream, whiteSpace: "nowrap" }}>
          <span style={{ fontFamily: SANS, color: C.ember }}>One rule</span>
          <span>number contains “INV-”</span>
          <span style={{ color: C.muted }}>and</span>
          <span>total ≤ 50,000</span>
        </div>
      </div>

      {PAPERS.map((p, i) => {
        const l = f - p.at;
        if (l < -2) return null;
        const arrive = i === 0 ? move(f, 0, 28) : pop(l, 0, 24, 90);
        const settle = move(l, 72, 96);
        const start: Pose = i === 0 ? HEART_PAPER : { x: 2500, y: 492, s: 0.61, rz: 7 };
        let pose = blend(blend(start, NEAR(i), arrive), SLOTS[i], settle);
        // out into the count: the three shrink towards the grids
        pose = blend(pose, { x: 620 + i * 340, y: 640, s: 0.07 }, leave);
        const read = pop(l, 20, 200, 120);
        const stamp = pop(l, 34, 15, 190);
        const small = settle;
        return (
          <React.Fragment key={p.doc.number}>
            <Placed pose={pose} opacity={1 - interpolate(leave, [0.6, 1], [0, 1], clamp)}>
              <Paper doc={p.doc}>
                <Reading box={AT.number} t={l < 20 ? 0 : read} opacity={1 - small} />
                {l >= 34 ? <div style={{ position: "absolute", inset: 0, border: `12px solid ${p.kind === "pass" ? C.pass : p.kind === "problem" ? C.problem : C.unsure}`, borderRadius: 6, opacity: stamp }} /> : null}
              </Paper>
            </Placed>
            {l >= 34 ? (
              <div style={{ position: "absolute", left: SLOTS[i].x - 300, top: 842, width: 600, textAlign: "center", opacity: interpolate(l, [34, 40], [0, 1], clamp) * (1 - leave) }}>
                <div style={{ display: "inline-block", transform: `scale(${mix(1.15, 1, stamp)})` }}>
                  <Pill kind={p.kind} size={60} />
                </div>
                <div style={{ marginTop: 12, fontFamily: SANS, fontSize: 48, color: C.cream, opacity: interpolate(l, [42, 52], [0, 1], clamp), whiteSpace: "nowrap" }}>{p.why}</div>
              </div>
            ) : null}
          </React.Fragment>
        );
      })}
    </>
  );
};
