import React from "react";
import { C, mix, move, pop, MONO } from "../theme";
import { BILL, Paper, Placed, Pose } from "../Paper";
import { Caption, Pill } from "../ui";

export const End: React.FC<{ f: number }> = ({ f }) => {
  const grow = move(f, 0, 34);
  const pose: Pose = {
    x: mix(1350, 1480, grow),
    y: mix(650, 500, grow),
    s: mix(0.08, 0.78, grow),
    ry: -12 * grow,
    rx: 5 * grow,
    rz: 3 * grow - f * 0.004,
  };
  const t = (at: number) => ({ opacity: Math.min(1, pop(f, at, 200) * 1.2), lift: mix(28, 0, pop(f, at, 26)) });
  return (
    <>
      <Placed pose={pose} opacity={move(f, 0, 10)}>
        <Paper doc={BILL}>
          <div style={{ position: "absolute", inset: 0, border: `12px solid ${C.pass}`, borderRadius: 6, opacity: move(f, 34, 46) }} />
        </Paper>
      </Placed>
      <div style={{ position: "absolute", left: 1350, top: 945, transform: `scale(${mix(0.5, 1, pop(f, 40, 16))})`, opacity: move(f, 40, 46) }}>
        <Pill kind="pass" size={60} />
      </div>
      <Caption x={130} y={270} size={170} {...t(10)}>papercheck</Caption>
      <Caption x={138} y={500} size={76} {...t(22)}>{"Write a rule.\nSend a paper.\nSee why."}</Caption>
      <div style={{ position: "absolute", left: 138, top: 820, fontFamily: MONO, fontSize: 54, color: C.ember, opacity: t(36).opacity, fontWeight: 500 }}>
        papercheck.omnaidu.com
      </div>
    </>
  );
};
