import React from 'react';
import { Composition } from 'remotion';
import { BoardScene, type BoardProps } from './templates/board/BoardScene.tsx';

export const FPS = 30;

/** The scene, its timeline and the colours arrive as input props from scripts/render.ts; the length follows the timeline. */
export const Root: React.FC = () => (
  <Composition
    id="Board"
    component={BoardScene as unknown as React.FC<Record<string, unknown>>}
    width={1920}
    height={1080}
    fps={FPS}
    durationInFrames={FPS * 10}
    defaultProps={{}}
    calculateMetadata={({ props }) => {
      const p = props as unknown as BoardProps;
      return { durationInFrames: Math.max(1, Math.ceil(p.timeline.total * FPS)), width: p.width, height: p.height };
    }}
  />
);
