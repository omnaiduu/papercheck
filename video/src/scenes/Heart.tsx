import React from "react";
import { interpolate } from "remotion";
import { C, clamp, mix, move, MONO, pop, SANS, window_ } from "../theme";
import { AT, BILL, onScreen, Paper, Placed, Pose, Reading } from "../Paper";
import { Caption, Mark, Pill, Value } from "../ui";

export const HEART_PAPER: Pose = { x: 450, y: 635, s: 0.82 };

const RIGHT = 955;
const ROWS = [386, 586];
const CHIP_W = 390;

export const Heart: React.FC<{ f: number }> = ({ f }) => {
  const enter = pop(f, 4, 22, 80);
  const pose: Pose = { ...HEART_PAPER, y: HEART_PAPER.y + (1 - enter) * 900, rz: (1 - enter) * 6 };
  const divider = move(f, 128, 156);
  const gather = move(f, 360, 390); // rows rise and become the rule of the next scene
  const chips = [
    { name: "number", value: "INV-1077", box: AT.number, read: 40, fly: 154, rule: "contains “INV-”" },
    { name: "total", value: "10,300.00", box: AT.total, read: 78, fly: 172, rule: "≤ 50,000" },
  ];
  return (
    <>
      <div style={{ opacity: 1 }}>
        <Placed pose={pose}>
          <Paper doc={BILL}>
            {chips.map((c) => (
              <Reading key={c.name} box={c.box} t={pop(f, c.read, 200, 120)} opacity={mix(1, 0.45, move(f, 200, 230))} />
            ))}
          </Paper>
        </Placed>
      </div>

      <Caption x={mix(1330, 122, divider)} y={mix(450, 52, divider)} size={mix(128, 104, divider)} opacity={window_(f, 22, 386)}>
        AI reads.
      </Caption>
      <div style={{ position: "absolute", left: 900, top: 80, width: 3, height: 920 * divider, background: C.line, opacity: 1 - gather }} />
      <Caption x={RIGHT} y={52} size={104} color={C.ember} opacity={window_(f, 140, 386)} lift={mix(30, 0, pop(f, 140, 200))}>
        Code decides.
      </Caption>

      {chips.map((c, i) => {
        const from = onScreen(HEART_PAPER, c.box.x, c.box.y);
        const appear = pop(f, c.read + 10, 16, 180);
        // first it lifts out next to the value, then it crosses the line
        const rest = { x: 870, y: onScreen(HEART_PAPER, 0, c.box.y + c.box.h / 2).y - 70 };
        const out = move(f, c.read + 12, c.read + 34);
        const over = move(f, c.fly, c.fly + 30);
        const x = mix(mix(from.x, rest.x, out), RIGHT, over);
        const y = mix(mix(from.y, rest.y, out), ROWS[i] - 68, over);
        const s = mix(0.7, 1, out);
        if (f < c.read + 10) return null;
        return (
          <div key={c.name} style={{ position: "absolute", left: x, top: y - gather * 140, transform: `scale(${s * appear})`, transformOrigin: "left center", opacity: 1 - move(f, 366, 386) }}>
            <Value name={c.name} value={c.value} width={CHIP_W} />
          </div>
        );
      })}

      {chips.map((c, i) => {
        const t = pop(f, 210 + i * 26, 200, 140);
        const ok = pop(f, 250 + i * 18, 12, 200);
        return (
          <div key={c.rule} style={{ position: "absolute", left: RIGHT + CHIP_W + 30, top: ROWS[i] - 30 - gather * 140, opacity: Math.min(1, t * 1.4) * (1 - move(f, 372, 388)), display: "flex", alignItems: "center", gap: 22, fontFamily: MONO, fontSize: 44, color: C.cream, whiteSpace: "nowrap" }}>
            <span style={{ transform: `translateX(${(1 - t) * 30}px)` }}>{c.rule}</span>
            <span style={{ display: "inline-block", transform: `scale(${ok})` }}>{f >= 250 + i * 18 ? <Mark kind="pass" size={52} /> : null}</span>
          </div>
        );
      })}

      <div style={{ position: "absolute", left: RIGHT, top: 730, width: 820, height: 2, background: C.line, transformOrigin: "left", transform: `scaleX(${move(f, 284, 302)})`, opacity: 1 - gather }} />
      {f >= 300 ? (
        <div style={{ position: "absolute", left: RIGHT, top: 784, transform: `scale(${mix(0.6, 1, pop(f, 300, 14, 160))})`, transformOrigin: "left center", opacity: interpolate(f, [300, 306], [0, 1], clamp) * (1 - move(f, 366, 384)) }}>
          <Pill kind="pass" size={92} />
        </div>
      ) : null}
      <div style={{ position: "absolute", left: RIGHT, top: 950, fontFamily: SANS, fontSize: 40, color: C.muted, opacity: window_(f, 312, 380) }}>
        Same values, same answer. Every time.
      </div>
    </>
  );
};
