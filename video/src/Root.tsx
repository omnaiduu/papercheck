import React from "react";
import { Composition, Still } from "remotion";
import { Film, DURATION } from "./Film";
import { Poster } from "./Poster";
import { Desks, DESKS } from "./clips/Desks";
import { Doubt, DOUBT } from "./clips/Doubt";
import { Fold, FOLD } from "./clips/Fold";
import { Chat, CHAT } from "./clips/Chat";

const CLIPS = [["desks", Desks, DESKS], ["doubt", Doubt, DOUBT], ["fold", Fold, FOLD], ["chat", Chat, CHAT]] as const;

export const Root: React.FC = () => (
  <>
    <Composition id="film" component={Film} durationInFrames={DURATION} fps={30} width={1920} height={1080} />
    <Still id="poster" component={Poster} width={1920} height={1080} />
    {CLIPS.map(([id, component, frames]) => (
      <Composition key={id} id={id} component={component} durationInFrames={frames} fps={30} width={1920} height={1080} />
    ))}
  </>
);
