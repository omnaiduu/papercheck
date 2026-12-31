import React from "react";
import { getStaticFiles, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, clamp, mix, MONO, move, pop } from "../theme";
import { Mark } from "../ui";
import { At, Em, Frame, Headlines, Stage } from "./common";

export const FOLD = 300;

const PHOTO = "fold-receipt.png";
const K = 1150 / 1080;
const X = 36;
const Y = 135;
/** a box given in the photo's own pixels, with room around it */
const box = (x: number, y: number, w: number, h: number, pad = 14) => ({ x: x * K - pad, y: y * K - pad, w: w * K + pad * 2, h: h * K + pad * 2 });
const HIDDEN = box(815, 464, 130, 52, 16);
const SUB = box(810, 353, 115, 42);
const VISA = box(835, 560, 118, 42);

export const Fold: React.FC = () => {
  const f = useCurrentFrame();
  if (!getStaticFiles().some((s) => s.name === PHOTO)) {
    throw new Error(`The clip "fold" needs the receipt photo at video/public/${PHOTO}. It is not in the repository (no real papers there): copy it in first.`);
  }
  const home = move(f, 279, 297);
  // search along the fold, stop where the total should be, tremble
  const seek = move(f, 4, 34);
  const shake = f > 34 && f < 66 ? Math.sin((f - 34) * 1.9) * 5 : 0;
  const jump = move(f, 66, 78) * (1 - home);
  const searching = { x: mix(330, HIDDEN.x, seek) + shake, y: HIDDEN.y + mix(14, 0, seek), w: HIDDEN.w, h: HIDDEN.h };
  const rest = { x: 330, y: HIDDEN.y + 14, w: HIDDEN.w, h: HIDDEN.h };
  const from = f >= 279 ? rest : searching;
  const main = { x: mix(from.x, SUB.x, jump), y: mix(from.y, SUB.y, jump), w: mix(from.w, SUB.w, jump), h: mix(from.h, SUB.h, jump) };
  const second = move(f, 80, 92) * (1 - move(f, 279, 288));
  const fly = move(f, 128, 156);
  const chipOut = 1 - move(f, 278, 290);
  const found = pop(f, 164, 14, 180);
  const tick = pop(f, 190, 13, 190);
  const stamp = pop(f, 208, 15, 220);
  const glow = move(f, 228, 244) * (1 - home);
  const strike = move(f, 240, 254);
  const chip = { x: mix(X + SUB.x, 1215, fly), y: mix(Y + SUB.y, 440, fly) };

  return (
    <Stage>
      <div style={{ position: "absolute", left: X, top: Y, width: 1080 * K, height: 760 * K, transform: "rotate(-1.2deg)", boxShadow: "0 50px 100px rgba(0,0,0,0.55)" }}>
        <Img src={staticFile(PHOTO)} style={{ width: "100%", height: "100%", display: "block", borderRadius: 8 }} />
        {glow > 0 ? (
          <svg width={1080 * K} height={760 * K} viewBox="0 0 1080 760" style={{ position: "absolute", left: 0, top: 0, overflow: "visible", opacity: glow, filter: "drop-shadow(0 0 26px rgba(221,166,63,0.95))" }}>
            <polygon points="0,494 1080,456 1080,512 0,549" fill="rgba(221,166,63,0.5)" stroke={C.unsure} strokeWidth="7" />
          </svg>
        ) : null}
        <Frame {...main} />
        <Frame {...VISA} thick={5} tint={0.08} opacity={second} />
      </div>

      {f >= 126 ? (
        <div style={{ position: "absolute", left: chip.x, top: chip.y, width: mix(160, 640, fly), height: mix(70, 224, fly), boxSizing: "border-box", borderRadius: 28, border: `4px solid ${C.ember}`, background: "#2a1b10", opacity: Math.min(1, move(f, 126, 132)) * chipOut, overflow: "hidden" }}>
          <At x={mix(10, 34, fly)} y={mix(4, 92, fly)} size={mix(46, 108, fly)} weight={500} font={MONO} color={C.cream}>53,000</At>
          <At x={36} y={12} size={66} color={C.muted} opacity={move(f, 146, 156)}>total</At>
          {f >= 164 ? (
            <div style={{ position: "absolute", right: 30, top: 16, transform: `scale(${mix(0.6, 1, found)})`, opacity: Math.min(1, found * 1.5), fontSize: 76, lineHeight: 1.05, color: C.cream }}>
              found
              <div style={{ position: "absolute", left: -10, top: "52%", height: 11, borderRadius: 6, width: `calc(${strike * 100}% + ${strike * 20}px)`, background: C.ember }} />
            </div>
          ) : null}
        </div>
      ) : null}

      {f >= 190 ? (
        <div style={{ position: "absolute", left: 1220, top: 700, display: "flex", alignItems: "center", gap: 24, opacity: Math.min(1, tick * 2) * chipOut, transform: `translateY(${mix(24, 0, tick)}px)`, fontSize: 70, color: C.cream, whiteSpace: "nowrap" }}>
          <Mark kind="pass" size={76} />
          items add up
        </div>
      ) : null}
      {f >= 208 ? (
        <div style={{ position: "absolute", left: 1290, top: 830, transform: `rotate(-7deg) scale(${mix(2.2, 1, stamp)})`, opacity: interpolate(f, [208, 213], [0, 1], clamp) * chipOut, border: `10px solid ${C.pass}`, borderRadius: 18, padding: "0 34px", color: C.pass, fontWeight: 700, fontSize: 112, lineHeight: 1.2, letterSpacing: 10 }}>
          PASS
        </div>
      ) : null}

      <Headlines f={f} end={FOLD} x={1210} y={130} width={700} size={108} align="left" lines={[
        { from: 0, to: 228, text: "What is\nthe total?" },
        { from: 228, to: 280, text: <>It <Em>never saw</Em>{"\n"}the total.</> },
      ]} />
    </Stage>
  );
};
