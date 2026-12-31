import React from "react";
import { C, mix, move, pop, SANS, window_ } from "../theme";
import { AT, Paper, Placed, Pose, QUOTE, Reading } from "../Paper";
import { Caption } from "../ui";
import { T } from "../times";

/** The paper at the end of the hook: whole page, title in view. The chat takes it from here. */
export const HOOK_END: Pose = { x: 1330, y: 590, s: 0.92, rx: 4, ry: -9, rz: 1 };

export const Hook: React.FC<{ f: number }> = ({ f }) => {
  const land = pop(f + 12, 0, 20, 90);
  const up = move(f, 118, 162);
  // Close on the lower half first: the title is above the picture.
  const near: Pose = { x: 1300, y: 150 - f * 0.06, s: 1.45, rx: 7, ry: -8, rz: -1.2 };
  const pose: Pose = {
    x: mix(near.x, HOOK_END.x, up),
    y: mix(near.y + (1 - land) * -500, HOOK_END.y, up),
    s: mix(near.s + (1 - land) * 0.15, HOOK_END.s, up),
    rx: mix(near.rx! + (1 - land) * 18, HOOK_END.rx!, up),
    ry: mix(near.ry!, HOOK_END.ry!, up),
    rz: mix(near.rz! - (1 - land) * 5, HOOK_END.rz!, up),
  };
  const stamp = pop(f, 66, 16, 220);
  const stampFade = mix(1, 0.45, move(f, 164, 180));
  const strike = move(f, 164, 180);
  const gone = f >= T.chat; // the chat scene draws the paper from here
  return (
    <>
      {gone ? null : (
        <Placed pose={pose}>
          <Paper doc={QUOTE}>
            <Reading box={AT.title} t={pop(f, 158, 200, 120)} />
            {f >= 66 ? (
              <div style={{ position: "absolute", left: 392, top: 884, transform: `rotate(-9deg) scale(${mix(2.4, 1, stamp)})`, opacity: Math.min(1, stamp * 1.6) * stampFade, border: `10px solid #238a4c`, borderRadius: 16, padding: "0 34px", color: "#238a4c", fontFamily: SANS, fontWeight: 700, fontSize: 92, lineHeight: 1.15, letterSpacing: 10, mixBlendMode: "multiply" }}>
                PASS
                <div style={{ position: "absolute", left: -20, top: "50%", height: 12, width: `${strike * 112}%`, background: "#c23b30" }} />
              </div>
            ) : null}
          </Paper>
        </Placed>
      )}
      <Caption x={110} y={420} size={128} opacity={window_(f, -10, 122)} lift={mix(30, 0, pop(f + 10, 0, 200))}>
        {"Can we\npay this?"}
      </Caption>
      <Caption x={110} y={420} size={128} opacity={window_(f, 162, T.chat + 4, 9)} lift={mix(30, 0, pop(f, 162, 200))}>
        {"It was never\n"}
        <span style={{ color: C.ember }}>a bill.</span>
      </Caption>
    </>
  );
};
