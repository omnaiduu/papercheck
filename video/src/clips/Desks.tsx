import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, clamp, mix, MONO, move, pop } from "../theme";
import { Mark, Pill } from "../ui";
import { At, Em, Frame, Headlines, Sheet, Stage } from "./common";

export const DESKS = 330;

type Rect = { x: number; y: number; w: number; h: number };
const blend = (a: Rect, b: Rect, t: number): Rect => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });

const PAIR = { y: 270, w: 700, h: 720 };
const THREE = { y: 270, w: 560, h: 720 };
const TABLE = { y: 245, h: 610 };
const ROW = [520, 710]; // middle of each row on the screen
const COLS = [{ x: 700, w: 366 }, { x: 1066, w: 368 }, { x: 1434, w: 366 }];

const PAPERS = [
  { title: "ORDER", col: "Ordered", values: ["40", "10"], total: true, pair: 150, three: 80 },
  { title: "DELIVERY\nNOTE", col: "Accepted", values: ["40", "7"], total: false, pair: 610, three: 680 },
  { title: "BILL", col: "Billed", values: ["40", "10"], total: true, pair: 1070, three: 1280 },
];

export const Desks: React.FC = () => {
  const f = useCurrentFrame();
  // on the way back the table parts, then the note leaves, then the two papers close up
  const apart = move(f, 66, 90) * (1 - move(f, 314, 328));
  const note = move(f, 72, 96) * (1 - move(f, 310, 320));
  const table = move(f, 100, 128) * (1 - move(f, 303, 316));
  const gone = 1 - interpolate(table, [0, 0.45], [0, 1], clamp);
  const cells = interpolate(table, [0.55, 1], [0, 1], clamp);
  const names = interpolate(table, [0.75, 1], [0, 1], clamp);
  const quiet1 = move(f, 240, 256);
  const tickTotals = pop(f, 30, 13, 180) * (1 - move(f, 66, 74));
  const pill = pop(f, 250, 14, 160);
  const out = 1 - move(f, 303, 312);

  // the reading frame: across row 1, then across row 2 and it stops on the 7
  const stops = [
    { at: 134, col: 0, row: 0 }, { at: 146, col: 1, row: 0 }, { at: 158, col: 2, row: 0 },
    { at: 184, col: 0, row: 1 }, { at: 198, col: 1, row: 1 },
  ];
  let fx = COLS[0].x, fy = ROW[0];
  for (let i = 1; i < stops.length; i++) {
    const t = move(f, stops[i].at - 6, stops[i].at + 2);
    fx = mix(fx, COLS[stops[i].col].x, t);
    fy = mix(fy, ROW[stops[i].row], t);
  }
  const frameOn = Math.min(move(f, 130, 136), 1 - move(f, 236, 246));
  const red7 = move(f, 208, 214);
  const red10 = move(f, 224, 230);

  return (
    <Stage>
      {PAPERS.map((p, i) => {
        const isNote = i === 1;
        let r: Rect = blend({ x: p.pair, ...PAIR }, { x: p.three, ...THREE }, apart);
        if (isNote) r = { x: p.three, y: mix(1120, THREE.y, note), w: THREE.w, h: THREE.h };
        r = blend(r, { x: COLS[i].x, y: TABLE.y, w: COLS[i].w, h: TABLE.h }, table);
        if (isNote && note <= 0) return null;
        const fade = isNote ? 1 - move(f, 310, 319) : 1;
        const w = r.w;
        return (
          <Sheet key={p.title} {...r} opacity={fade} flat={table > 0.9}>
            <At x={0} y={48} w={w} size={isNote ? 72 : mix(108, 84, apart)} weight={700} color="#1f2a4d" align="center" opacity={gone}>{p.title}</At>
            {[["Monitor arms", "4,600"], ["Desks", "6,400"], ["Tax", "660"]].map(([name, amount], j) =>
              isNote && j === 2 ? null : (
                <React.Fragment key={name}>
                  <At x={44} y={280 + j * 74} size={46} color="#a29d90" opacity={gone}>{name}</At>
                  <At x={0} y={280 + j * 74} w={w - 44} size={46} color="#a29d90" align="right" opacity={gone}>{isNote ? p.values[j] : amount}</At>
                </React.Fragment>
              ),
            )}
            {p.total ? (
              <>
                <div style={{ position: "absolute", left: 44, right: 44, top: 528, height: 5, background: C.ink, opacity: gone }} />
                <At x={44} y={566} size={mix(68, 58, apart)} weight={500} opacity={gone}>Total</At>
                <At x={0} y={mix(552, 626, apart)} w={w - 44} size={mix(96, 72, apart)} weight={700} align="right" opacity={gone}>11,660</At>
              </>
            ) : null}
            <At x={0} y={46} w={w} size={72} weight={700} align="center" opacity={cells}>{p.col}</At>
            <div style={{ position: "absolute", left: 0, right: 0, top: 168, height: 5, background: C.ink, opacity: cells }} />
          </Sheet>
        );
      })}

      {/* the names, the joined sheet's left edge */}
      {table > 0.75 ? (
        <Sheet x={710 - 590 * names} y={TABLE.y} w={590 * names} h={TABLE.h} flat={table > 0.9}>
          {["Monitor arm", "Desk"].map((n, i) => (
            <At key={n} x={52} y={ROW[i] - TABLE.y - 50} size={82} weight={500} opacity={interpolate(names, [0.6, 1], [0, 1], clamp) * (i === 0 ? mix(1, 0.3, quiet1) : 1)}>{n}</At>
          ))}
          <div style={{ position: "absolute", left: 0, right: 0, top: 168, height: 5, background: C.ink }} />
        </Sheet>
      ) : null}
      {cells > 0 ? <div style={{ position: "absolute", left: 710 - 590 * names, width: 1090 + 590 * names, top: 614, height: 3, background: "#cfc9bb", opacity: cells }} /> : null}

      <Frame x={fx + 72} y={fy - 80} w={222} h={160} opacity={frameOn} />

      {PAPERS.map((p, i) =>
        p.values.map((v, j) => {
          const red = j === 1 && i === 1 ? red7 : j === 1 && i === 2 ? red10 : 0;
          return (
            <At key={p.col + j} x={COLS[i].x} y={ROW[j] - 72} w={COLS[i].w} size={124} weight={500} font={MONO} align="center" color={red > 0.5 ? "#c2362a" : C.ink} opacity={cells * (j === 0 ? mix(1, 0.3, quiet1) : 1)}>
              <span style={{ display: "inline-block", transform: `scale(${1 + Math.sin(red * Math.PI) * 0.18})` }}>{v}</span>
            </At>
          );
        }),
      )}

      {/* a green tick at the end of row 1 */}
      <div style={{ position: "absolute", left: 1702, top: ROW[0] - 40, width: 84, transform: `scale(${pop(f, 170, 12, 190)})`, opacity: f >= 170 ? cells * mix(1, 0.35, quiet1) : 0 }}>
        <Mark kind="pass" size={84} />
      </div>

      {tickTotals > 0.01 ? (
        <div style={{ position: "absolute", left: 885, top: 805, width: 150, height: 150, borderRadius: 99, background: C.bg, border: `8px solid ${C.pass}`, display: "grid", placeItems: "center", transform: `scale(${tickTotals})` }}>
          <Mark kind="pass" size={100} />
        </div>
      ) : null}

      {f >= 250 ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 885, display: "flex", justifyContent: "center", transform: `scale(${mix(1.35, 1, pill)})`, opacity: Math.min(1, pill * 2) * out }}>
          <Pill kind="problem" size={92} />
        </div>
      ) : null}

      <Headlines f={f} end={DESKS} x={0} y={70} width={1920} size={120} lines={[
        { from: 0, to: 66, text: "The totals match." },
        { from: 66, to: 240, text: "Now line by line." },
        { from: 240, to: 309, text: <>Billed <Em>10</Em>, accepted <Em>7</Em>.</> },
      ]} />
    </Stage>
  );
};
