import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Hook } from "./scenes/Hook";
import { Chat } from "./scenes/Chat";
import { Heart } from "./scenes/Heart";
import { Three } from "./scenes/Three";
import { Count } from "./scenes/Count";
import { End } from "./scenes/End";
import { C } from "./theme";
import { T } from "./times";

export { DURATION } from "./times";

export const Film: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: "hidden" }}>
      {f < T.chat + 40 ? <Hook f={f} /> : null}
      {f >= T.chat && f < T.heart + 30 ? <Chat f={f - T.chat} /> : null}
      {f >= T.heart && f < T.three ? <Heart f={f - T.heart} /> : null}
      {f >= T.three && f < T.count + 40 ? <Three f={f - T.three} /> : null}
      {f >= T.count && f < T.end + 30 ? <Count f={f - T.count} /> : null}
      {f >= T.end ? <End f={f - T.end} /> : null}
    </AbsoluteFill>
  );
};
