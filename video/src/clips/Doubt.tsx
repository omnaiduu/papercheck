import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, clamp, mix, MONO, move, pop } from "../theme";
import { Mark, Pill } from "../ui";
import { At, Em, Frame, Headlines, Sheet, Stage } from "./common";

export const DOUBT = 360;

const P = { x: 40, y: 80, w: 690, h: 920 };
const ROWS = [{ name: "Cheesecake", amount: "18,000", y: 430 }, { name: "Carrot cake", amount: "22,000", y: 540 }, { name: "Total", amount: "40,000", y: 730 }];
const AMOUNT_X = 390; // inside the paper, left edge of the amounts

export const Doubt: React.FC = () => {
  const f = useCurrentFrame();
  const end = move(f, 339, 357);
  const outline = move(f, 10, 40) * (1 - end);
  const quietName = move(f, 168, 188) * (1 - end);
  const ink = move(f, 60, 108) * (1 - move(f, 144, 182));
  const front = mix(200, P.h + 70, ink);
  const notSure = pop(f, 108, 14, 160);
  const notSureOn = f >= 108 ? 1 - move(f, 144, 156) : 0;
  const reads = [204, 225, 246];
  let fy = ROWS[0].y;
  for (let i = 1; i < 3; i++) fy = mix(fy, ROWS[i].y, move(f, reads[i] - 4, reads[i] + 4));
  const frameOn = Math.min(move(f, 200, 206), 1 - move(f, 268, 278));
  const join = move(f, 282, 306);
  const pass = pop(f, 316, 14, 160);

  // the wavy edge of the ink
  const wave = Array.from({ length: 27 }, (_, i) => {
    const x = (i / 26) * P.w;
    return `${x},${front - 40 + Math.sin(i * 0.9 + f * 0.09) * 20 + Math.sin(i * 0.37) * 16}`;
  });

  // where each amount goes in the sum on the right
  const sumX = [775, 1121, 1467];
  return (
    <Stage>
      <Sheet {...P}>
        <At x={0} y={78} w={P.w} size={88} weight={700} align="center" color={quietName > 0.5 ? "#a7a397" : "#3c382f"}>
          <span style={{ filter: "blur(17px)" }}>Maple Cafe</span>
        </At>
        <div style={{ position: "absolute", left: 40, right: 40, top: 262, borderTop: "4px dashed #b9b3a4" }} />
        <div style={{ position: "absolute", left: 40, right: 40, top: 562, height: 6, background: C.ink }} />
        {ROWS.map((r, i) => (
          <React.Fragment key={r.name}>
            <At x={40} y={r.y - P.y - 36} size={i === 2 ? 70 : 60} weight={i === 2 ? 700 : 400}>{r.name}</At>
            <At x={AMOUNT_X} y={r.y - P.y - 45} w={270} size={74} weight={i === 2 ? 500 : 400} font={MONO} align="right">{r.amount}</At>
          </React.Fragment>
        ))}
        {ink > 0 ? (
          <svg width={P.w} height={P.h} style={{ position: "absolute", left: 0, top: 0, mixBlendMode: "multiply", opacity: Math.min(1, ink * 6) }}>
            <polygon points={`0,0 ${P.w},0 ${wave.slice().reverse().join(" ")}`} fill="#efb23c" opacity="0.72" />
          </svg>
        ) : null}
      </Sheet>

      {/* the doubt sits on the name */}
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        {outline > 0 ? (
          <rect x={P.x + 66} y={P.y + 58} width={P.w - 132} height={140} rx={24} fill="none" stroke={quietName > 0.5 ? "#8d897e" : C.unsure} strokeWidth={quietName > 0.5 ? 7 : 12} pathLength={1} strokeDasharray={`${outline} 1`} opacity={mix(1, 0.8, quietName) * Math.min(1, outline * 20)} />
        ) : null}
      </svg>

      <Frame x={P.x + AMOUNT_X - 16} y={fy - 60} w={300} h={116} opacity={frameOn} />

      {reads.map((at, i) => {
        const t = pop(f, at + 8, 14, 180);
        return f >= at + 8 ? (
          <div key={at} style={{ position: "absolute", left: 770, top: ROWS[i].y - 50, padding: "3px 34px 9px", borderRadius: 24, border: `4px solid ${C.ember}`, background: "#2a1b10", color: C.cream, fontSize: 68, lineHeight: 1.1, transform: `scale(${mix(0.6, 1, t)})`, transformOrigin: "left center", opacity: Math.min(1, t * 1.5) * (1 - move(f, 276, 286)) }}>
            found
          </div>
        ) : null;
      })}

      {/* the amounts leave the paper and become one sum: dark tags, readable on paper and off it */}
      {f >= 282
        ? ROWS.map((r, i) => {
            const tag = Math.min(1, join * 8) * (1 - interpolate(f, [304, 312], [0, 1], clamp));
            return (
              <div key={r.amount} style={{ position: "absolute", left: mix(P.x + AMOUNT_X - 2, sumX[i], join), top: mix(r.y - 45, 636, join), padding: "0 4px", borderRadius: 14, background: `rgba(42,27,16,${tag})`, boxShadow: `0 0 0 4px rgba(255,106,42,${tag})`, fontFamily: MONO, fontSize: 74, fontWeight: 500, lineHeight: 1.15, color: tag > 0.5 || join > 0.6 ? C.cream : C.ink, opacity: 1 - end }}>
                {r.amount}
              </div>
            );
          })
        : null}
      <At x={1059} y={638} size={68} font={MONO} color={C.muted} opacity={move(f, 298, 308) * (1 - end)}>+</At>
      <At x={1405} y={638} size={68} font={MONO} color={C.muted} opacity={move(f, 298, 308) * (1 - end)}>=</At>

      {f >= 310 ? (
        <div style={{ position: "absolute", left: 1762, top: 632, transform: `scale(${pop(f, 310, 12, 190)})`, opacity: 1 - end }}>
          <Mark kind="pass" size={96} />
        </div>
      ) : null}
      {f >= 316 ? (
        <div style={{ position: "absolute", left: 1085, top: 790, transform: `scale(${mix(1.35, 1, pass)})`, opacity: interpolate(f, [316, 322], [0, 1], clamp) * (1 - end) }}>
          <Pill kind="pass" size={100} />
        </div>
      ) : null}
      {notSureOn > 0 ? (
        <div style={{ position: "absolute", left: 1010, top: 540, transform: `scale(${mix(1.35, 1, notSure)})`, opacity: Math.min(1, notSure * 2) * notSureOn }}>
          <Pill kind="unsure" size={120} />
        </div>
      ) : null}

      <Headlines f={f} end={DOUBT} x={785} y={90} width={1100} size={112} align="left" lines={[
        { from: 0, to: 60, text: "The shop name\nis blurred." },
        { from: 60, to: 144, text: "So the app\ndoubted everything." },
        { from: 144, to: 339, text: <>Put the doubt{"\n"}on the <Em>value</Em>.</> },
      ]} />
    </Stage>
  );
};
