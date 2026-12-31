import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, clamp, mix, move, pop } from "../theme";
import { Mark, Pill } from "../ui";
import { At, Em, Frame, Headlines, Sheet, Stage, Tap } from "./common";

export const CHAT = 420;

const CARD = { x: 90, y: 260, w: 1190, h: 390 };
const FORM = { x: 1430, w: 370, h: 270, y: [215, 615] };

const Sign: React.FC<{ x: number; y: number; w: number; seed: number }> = ({ x, y, w, seed }) => (
  <svg width={w} height={60} viewBox="0 0 160 60" preserveAspectRatio="none" style={{ position: "absolute", left: x, top: y }}>
    <path d={seed ? "M4 40c14-34 20-30 22-4s14 6 24-12 6 34 22 14 16-30 22-6 18 4 30-12 14 18 30 2" : "M6 34c10 18 24-36 30-14s-2 36 18 10 20-24 22-2 12 20 26-8 12 30 24 14 12-18 28-10"} fill="none" stroke="#1d2b6b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Leave: React.FC = () => (
  <>
    <At x={28} y={24} size={56} weight={700} color="#1f2a4d">{"LEAVE\nREQUEST"}</At>
    {[152, 176].map((y) => <div key={y} style={{ position: "absolute", left: 28, right: 28, top: y, height: 10, borderRadius: 5, background: "#d3cec1" }} />)}
    <Sign x={28} y={192} w={140} seed={0} />
    <Sign x={200} y={192} w={140} seed={1} />
    <div style={{ position: "absolute", left: 28, width: 140, top: 252, height: 3, background: "#8b867a" }} />
    <div style={{ position: "absolute", left: 200, width: 140, top: 252, height: 3, background: "#8b867a" }} />
  </>
);

export const Chat: React.FC = () => {
  const f = useCurrentFrame();
  const end = move(f, 399, 417);

  const bubble = pop(f, 8, 20, 100);
  const bubbleOn = f >= 8 ? 1 - move(f, 58, 68) : 0;
  const read = Math.min(move(f, 66, 76), 1 - move(f, 126, 136));
  const out = move(f, 80, 106); // the chip leaves the form
  const slide = move(f, 142, 164); // and goes into the card
  const and = pop(f, 166, 14, 180);
  const join = f >= 164 ? 1 : 0;
  const click = Math.sin(move(f, 163, 175) * Math.PI);
  const sweep = move(f, 204, 228);
  const save = pop(f, 252, 16, 140);
  const saved = move(f, 276, 282) * (1 - end);
  // on the way back the claim leaves first, then the forms return
  const aside = move(f, 300, 316) * (1 - move(f, 407, 418));
  const claim = move(f, 312, 332) * (1 - move(f, 397, 408));
  const redTitle = move(f, 354, 360);
  const problem = pop(f, 362, 14, 160);

  const wait = { x: 90, y: 720 };
  const home = { x: CARD.x + 40, y: CARD.y + 240 };
  const chipFrom = { x: FORM.x - 20, y: FORM.y[0] + 20 };
  const chip = {
    x: mix(mix(chipFrom.x, wait.x, out), home.x, slide),
    y: mix(mix(chipFrom.y, wait.y, out), home.y, slide) + end * 90,
    s: mix(mix(0.3, 1, out), 1, slide),
  };
  const chipOn = f >= 80 ? Math.min(1, move(f, 80, 86)) * (1 - end) : 0;

  return (
    <Stage>
      {/* the rule */}
      <div style={{ position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h, borderRadius: 36, background: C.panel, border: `6px solid ${C.line}`, boxSizing: "border-box", transform: `scale(${1 + click * 0.025})` }} />
      <div style={{ position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h, borderRadius: 36, border: `8px solid ${C.cream}`, boxSizing: "border-box", opacity: saved }} />
      <At x={CARD.x + 66} y={CARD.y + 56} size={76} color={C.cream}>Both signatures are there</At>
      <At x={CARD.x + 66} y={CARD.y + 158} size={66} weight={700} color={C.ember} opacity={Math.min(1, and * 1.5) * (f >= 166 ? 1 - move(f, 399, 408) : 0)}>and</At>

      {chipOn > 0 ? (
        <div style={{ position: "absolute", left: chip.x, top: chip.y, transform: `scale(${chip.s})`, transformOrigin: "left top", opacity: chipOn, height: 122, boxSizing: "border-box", display: "flex", alignItems: "center", padding: "0 30px", borderRadius: 26, border: `${join ? 0 : 5}px solid ${C.ember}`, background: join ? "rgba(255,106,42,0.17)" : "#2a1b10", color: C.cream, fontSize: 70, whiteSpace: "nowrap" }}>
          Title contains “Leave”
        </div>
      ) : null}

      {/* yes */}
      {f >= 108 && f < 158 ? (
        <div style={{ position: "absolute", left: wait.x, top: 870, padding: "10px 60px 16px", borderRadius: 99, border: `4px solid ${C.cream}`, background: f >= 140 && f < 148 ? "#3a3529" : "transparent", color: C.cream, fontSize: 68, opacity: move(f, 108, 116) * (1 - move(f, 148, 156)), transform: `scale(${f >= 140 && f < 147 ? 0.93 : 1})` }}>
          Yes
        </div>
      ) : null}
      <Tap f={f} at={140} x={wait.x + 140} y={925} />

      {/* what the person says */}
      {bubbleOn > 0 ? (
        <div style={{ position: "absolute", left: mix(-700, 90, bubble), top: mix(1000, 790, bubble), padding: "30px 52px 36px", borderRadius: "48px 48px 48px 8px", background: "#353124", color: C.cream, fontSize: 70, whiteSpace: "nowrap", opacity: bubbleOn }}>
          Expense claims get mixed in
        </div>
      ) : null}

      {/* save grows out of the card */}
      {f >= 252 ? (
        <div style={{ position: "absolute", left: CARD.x + CARD.w / 2 - 150, top: mix(CARD.y + CARD.h - 130, CARD.y + CARD.h + 40, save), width: 300, height: 130, borderRadius: 30, background: C.cream, color: C.bg, display: "grid", placeItems: "center", fontSize: 72, fontWeight: 500, opacity: Math.min(1, save * 1.5) * (1 - move(f, 300, 310)), transform: `scale(${f >= 276 && f < 283 ? 0.93 : 1})` }}>
          Save
        </div>
      ) : null}
      <Tap f={f} at={276} x={CARD.x + CARD.w / 2 + 70} y={CARD.y + CARD.h + 115} />

      {/* two leave forms */}
      {FORM.y.map((y, i) => (
        <Sheet key={y} x={FORM.x + aside * 560} y={y} w={FORM.w} h={FORM.h}>
          <Leave />
        </Sheet>
      ))}
      <Frame x={FORM.x + 14} y={FORM.y[0] + 14} w={318} h={148} opacity={read} thick={10} />
      {sweep > 0 && sweep < 1 ? (
        <div style={{ position: "absolute", left: FORM.x - 30, width: FORM.w + 60, top: mix(FORM.y[0] - 20, FORM.y[1] + FORM.h + 10, sweep), height: 12, borderRadius: 6, background: C.ember, boxShadow: `0 0 30px ${C.ember}` }} />
      ) : null}
      {FORM.y.map((y, i) => {
        const at = i === 0 ? 214 : 230;
        const t = pop(f, at, 13, 180);
        return f >= at ? (
          <div key={y} style={{ position: "absolute", left: FORM.x + aside * 560, width: FORM.w, top: y + FORM.h + 10, display: "flex", justifyContent: "center", opacity: Math.min(1, t * 2) * (1 - move(f, 399, 405)), transform: `scale(${mix(1.3, 1, t)})` }}>
            <Pill kind="pass" size={66} />
          </div>
        ) : null;
      })}

      {/* the wrong paper */}
      {claim > 0 ? (
        <Sheet x={mix(1960, 1350, claim)} y={235} w={520} h={620} rz={mix(6, 0, claim)}>
          <At x={40} y={44} size={86} weight={700} color="#1f2a4d">{"EXPENSE\nCLAIM"}</At>
          {[300, 344, 388].map((y) => <div key={y} style={{ position: "absolute", left: 40, right: 40, top: y, height: 13, borderRadius: 7, background: "#d3cec1" }} />)}
          <Sign x={40} y={470} w={200} seed={0} />
          <Sign x={280} y={470} w={200} seed={1} />
          {[40, 280].map((x) => <div key={x} style={{ position: "absolute", left: x, width: 200, top: 540, height: 4, background: "#8b867a" }} />)}
          {[40, 280].map((x, i) => (
            <div key={x} style={{ position: "absolute", left: x + 60, top: 548, width: 72, transform: `scale(${pop(f, 334 + i * 9, 12, 200)})`, opacity: f >= 334 + i * 9 ? 1 : 0 }}>
              <Mark kind="pass" size={72} />
            </div>
          ))}
          <div style={{ position: "absolute", left: 20, top: 30, width: 450, height: 222, border: `11px solid ${C.problem}`, borderRadius: 16, boxSizing: "border-box", opacity: redTitle, transform: `scale(${mix(1.08, 1, redTitle)})` }} />
        </Sheet>
      ) : null}
      {f >= 362 ? (
        <div style={{ position: "absolute", left: 1350, width: 430, top: 885, display: "flex", justifyContent: "center", transform: `scale(${mix(1.35, 1, problem)})`, opacity: interpolate(f, [362, 368], [0, 1], clamp) * (1 - move(f, 399, 408)) }}>
          <Pill kind="problem" size={86} />
        </div>
      ) : null}

      <Headlines f={f} end={CHAT} x={0} y={62} width={1920} size={112} lines={[
        { from: 0, to: 62, text: <><Em>You</Em> say it.</> },
        { from: 62, to: 134, text: <><Em>The AI</Em> suggests one check.</> },
        { from: 134, to: 200, text: <><Em>Code</Em> joins it.</> },
        { from: 200, to: 250, text: <><Em>Code</Em> tries it.</> },
        { from: 250, to: 300, text: <><Em>Your click</Em> saves it.</> },
        { from: 300, to: 401, text: "Now an expense claim comes in." },
      ]} />
    </Stage>
  );
};
