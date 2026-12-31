import React from "react";
import { interpolate } from "remotion";
import { C, clamp, mix, move, pop, SANS } from "../theme";
import { Paper, Placed, Pose, PW, PH, QUOTE } from "../Paper";
import { Caption, Logo } from "../ui";
import { HOOK_END } from "./Hook";
import { T } from "../times";

const LINE = "our bills, max 50,000. sometimes a quote gets mixed in";

const X = 150;
const W = 1620;

const Bubble: React.FC<{ y: number; t: number; children: React.ReactNode }> = ({ y, t, children }) => (
  <div style={{ position: "absolute", right: 1920 - X - W, top: y, opacity: Math.min(1, t * 1.5), transform: `translateY(${(1 - t) * 40}px)`, background: "#2b281e", borderRadius: 36, padding: "18px 42px", fontSize: 58, lineHeight: 1.3, color: C.cream, whiteSpace: "nowrap" }}>
    {children}
  </div>
);

export const Chat: React.FC<{ f: number }> = ({ f }) => {
  const fly = move(f, 0, 30);
  // The hook's paper shrinks into the attachment of the chat.
  const thumb: Pose = { x: X + W - 450, y: 260, s: 0.13 };
  const pose: Pose = {
    x: mix(HOOK_END.x, thumb.x, fly),
    y: mix(HOOK_END.y, thumb.y, fly),
    s: mix(HOOK_END.s, thumb.s, fly),
    rx: mix(HOOK_END.rx!, 0, fly),
    ry: mix(HOOK_END.ry!, 0, fly),
    rz: mix(HOOK_END.rz!, 0, fly),
  };
  const ui = move(f, 10, 32);
  const typed = Math.floor(interpolate(f, [30, 90], [0, LINE.length], clamp));
  const sent = f >= 100;
  const press = f >= 212 && f < 222;
  const chosen = f >= 222;
  const out = move(f, T.heart - T.chat - 14, T.heart - T.chat + 8);
  const caret = Math.floor(f / 8) % 2 === 0;
  return (
    <div style={{ position: "absolute", inset: 0, fontFamily: SANS, opacity: 1 - out, transform: `translateY(${-out * 80}px)` }}>
      <Caption x={X} y={56} size={76} opacity={ui}>Say it in plain words.</Caption>
      <div style={{ position: "absolute", right: 1920 - X - W, top: 78, display: "flex", alignItems: "center", gap: 14, color: C.muted, fontSize: 36, opacity: ui }}>
        <Logo size={44} /> papercheck
      </div>
      <div style={{ position: "absolute", left: X, top: 170, width: W, height: 1.5, background: C.line, opacity: ui }} />

      {/* the attached paper */}
      <div style={{ position: "absolute", left: X + W - 540, top: 185, width: 540, height: 150, borderRadius: 26, border: `2px solid ${C.line}`, background: C.panel, opacity: ui }} />
      <div style={{ position: "absolute", left: X + W - 360, top: 213, opacity: ui, color: C.cream, fontSize: 36, lineHeight: 1.35 }}>
        harrow-farm.png
        <div style={{ color: C.muted, fontSize: 30 }}>1 page</div>
      </div>
      <Placed pose={pose}>
        <Paper doc={QUOTE} />
      </Placed>

      {sent ? <Bubble y={360} t={pop(f, 100, 22)}>{"our bills, max 50,000."}<br />sometimes a quote gets mixed in</Bubble> : null}

      <div style={{ position: "absolute", left: X, top: 576, fontSize: 64, color: C.cream, letterSpacing: -0.8, opacity: Math.min(1, pop(f, 126, 200) * 1.4), transform: `translateY(${(1 - pop(f, 126, 24)) * 30}px)` }}>
        What does every real bill of yours have?
      </div>

      {!chosen ? (
        <div style={{ position: "absolute", right: 1920 - X - W, top: 688, display: "flex", gap: 24, opacity: Math.min(1, pop(f, 160, 200) * 1.3) }}>
          {["Its number has INV-", "Something else"].map((label, i) => (
            <div key={label} style={{ border: `2px solid ${i === 0 && f > 196 ? C.ember : C.line}`, background: i === 0 && press ? "#3a2313" : "transparent", borderRadius: 999, padding: "18px 42px", fontSize: 54, color: C.cream, transform: `scale(${i === 0 && press ? 0.96 : 1})` }}>
              {label}
            </div>
          ))}
        </div>
      ) : (
        <Bubble y={688} t={pop(f, 222, 24)}>Its number has INV-</Bubble>
      )}

      {/* a finger's tap, not a mouse */}
      {f > 196 && f < 232 ? (
        <div style={{ position: "absolute", left: mix(1600, 1100, move(f, 196, 212)) - 34, top: mix(960, 738, move(f, 196, 212)) - 34, width: 68, height: 68, borderRadius: 99, background: "rgba(239,236,230,0.28)", border: "3px solid rgba(239,236,230,0.85)", transform: `scale(${press ? 0.75 : 1})`, opacity: 1 - interpolate(f, [222, 232], [0, 1], clamp) }} />
      ) : null}

      <div style={{ position: "absolute", left: X, top: 816, display: "flex", alignItems: "center", gap: 22, fontSize: 50, color: C.muted, opacity: Math.min(1, pop(f, 246, 200) * 1.3) }}>
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke={C.ember} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9.5 18 20 6.5" /></svg>
        Your rule: total ≤ 50,000, number contains “INV-”
      </div>

      <div style={{ position: "absolute", left: X, top: 904, width: W, height: 140, borderRadius: 34, border: `2px solid ${!sent && f > 26 ? "#6b6351" : C.line}`, background: C.panel, opacity: ui }}>
        <div style={{ position: "absolute", left: 44, top: 34, fontSize: 56, color: !sent && typed > 0 ? C.cream : C.muted, whiteSpace: "pre" }}>
          {sent ? "Answer, or ask for a change" : typed > 0 ? LINE.slice(0, typed) : "What should be checked?"}
          {!sent && typed > 0 && caret ? <span style={{ color: C.ember }}>|</span> : null}
        </div>
        <div style={{ position: "absolute", right: 28, top: 28, width: 84, height: 84, borderRadius: 22, background: C.ember, opacity: !sent && typed === LINE.length ? 1 : 0.35, transform: `scale(${f >= 96 && f < 102 ? 0.9 : 1})`, display: "grid", placeItems: "center" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke={C.bg} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </div>
      </div>
    </div>
  );
};
