import React from "react";
import { AbsoluteFill } from "remotion";
import { C } from "./theme";
import { AT, Paper, Placed, QUOTE, Reading } from "./Paper";
import { Caption, Logo, Pill } from "./ui";

export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg, overflow: "hidden" }}>
    <Placed pose={{ x: 1420, y: 590, s: 1.0, ry: -13, rx: 5, rz: 2.5 }}>
      <Paper doc={QUOTE}>
        <Reading box={AT.title} t={1} />
      </Paper>
    </Placed>
    <div style={{ position: "absolute", left: 110, top: 100, display: "flex", alignItems: "center", gap: 20 }}>
      <Logo size={68} />
      <Caption x={92} y={2} size={60} opacity={1}>papercheck</Caption>
    </div>
    <Caption x={110} y={290} size={148} opacity={1}>{"AI reads.\n"}<span style={{ color: C.ember }}>Code decides.</span></Caption>
    <div style={{ position: "absolute", left: 114, top: 700 }}>
      <Pill kind="problem" size={80} />
    </div>
    <Caption x={118} y={850} size={58} opacity={1} color={C.muted}>
      no INV- number. It is a quote.
    </Caption>
  </AbsoluteFill>
);
