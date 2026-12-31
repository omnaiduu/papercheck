import React from "react";
import { Composition, Still } from "remotion";
import { Film, DURATION } from "./Film";
import { Poster } from "./Poster";

export const Root: React.FC = () => (
  <>
    <Composition id="film" component={Film} durationInFrames={DURATION} fps={30} width={1920} height={1080} />
    <Still id="poster" component={Poster} width={1920} height={1080} />
  </>
);
