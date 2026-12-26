import React from 'react';
import { Composition } from 'remotion';
import { BoardScene, type BoardProps } from './templates/board/BoardScene.tsx';

export const FPS = 30;

/** Without props the board has nothing to draw; say how to give it some instead of crashing the Studio. */
const Guarded: React.FC<Partial<BoardProps>> = props =>
  props.scene && props.timeline && props.colours && props.type
    ? <BoardScene {...(props as BoardProps)} width={props.width ?? 1920} height={props.height ?? 1080} />
    : <div style={{ padding: 40, fontSize: 40 }}>No scene given. Use npm run studio, or pass --props with a scene.</div>;

/** The scene, its timeline and the colours arrive as input props from scripts/render.ts; the length follows the timeline. */
export const Root: React.FC = () => (
  <Composition
    id="Board"
    component={Guarded as unknown as React.FC<Record<string, unknown>>}
    width={1920}
    height={1080}
    fps={FPS}
    durationInFrames={FPS * 10}
    defaultProps={{}}
    calculateMetadata={({ props }) => {
      const p = props as unknown as BoardProps;
      if (!p.timeline) return {};
      return { durationInFrames: Math.max(1, Math.ceil(p.timeline.total * FPS)), width: p.width, height: p.height };
    }}
  />
);
