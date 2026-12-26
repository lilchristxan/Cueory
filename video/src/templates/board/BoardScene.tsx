import React, { useEffect, useState } from 'react';
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { BoardItem, BoardScene as Scene } from '../../lib/scene.ts';
import { momentOf, stepAt, type Timeline } from '../../lib/timeline.ts';
import type { BoardColours, BoardType } from '../../lib/tokens.ts';
import { SIZES, SINGLE_LINE_HEIGHT } from '../../lib/board-sizes.ts';

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;
const FONT_FILE = 'lato-latin-400-normal.woff2';

export interface BoardProps {
  scene: Scene;
  timeline: Timeline;
  colours: BoardColours;
  type: BoardType;
  width: number;
  height: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => { const c = clamp(v); return c * c * (3 - 2 * c); };

function useFont(family: string) {
  const [handle] = useState(() => delayRender('Loading the board font'));
  useEffect(() => {
    const face = new FontFace(family, `url(${staticFile(FONT_FILE)})`);
    face.load().then(() => { document.fonts.add(face); continueRender(handle); }).catch(err => { throw err; });
  }, [handle, family]);
}

function inkColour(c: BoardColours, ink: 'white' | 'unknown' | 'units') {
  return ink === 'unknown' ? c.unknown : ink === 'units' ? c.units : c.ink;
}

export const BoardScene: React.FC<BoardProps> = ({ scene, timeline, colours, type, width, height }) => {
  useFont(type.family);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const stepTime = stepAt(timeline, t);
  const step = scene.steps.find(s => s.id === stepTime.id)!;

  const strokes: React.ReactNode[] = [];
  const nodes: React.ReactNode[] = [];
  const cards: React.ReactNode[] = [];

  step.items.forEach((item: BoardItem, i) => {
    const start = momentOf(timeline, item.on, item.at);
    const end = item.until ? momentOf(timeline, item.until.on, item.until.at) : Infinity;
    if (t < start || t >= end) return;
    const p = clamp((t - start) / item.dur);
    const colour = inkColour(colours, item.ink);
    if (item.kind === 'text') {
      const px = SIZES[item.size];
      const tx = item.align === 'left' ? '0' : item.align === 'center' ? '-50%' : '-100%';
      const w = ease(p);
      nodes.push(
        <div key={i} style={{ position: 'absolute', left: item.x, top: item.y, transform: `translateX(${tx})`, whiteSpace: 'pre' }}>
          <div style={{
            fontFamily: type.family, fontSize: px, lineHeight: item.text.includes('\n') ? type.leading : SINGLE_LINE_HEIGHT, color: colour, fontVariantNumeric: 'tabular-nums lining-nums',
            padding: item.boxed ? `${px * 0.1}px ${px * 0.3}px` : 0,
            border: item.boxed ? `${Math.max(5, px * 0.05)}px solid ${p >= 1 ? colour : 'transparent'}` : 'none',
            borderRadius: px * 0.22,
            textDecoration: item.struck && p >= 1 ? 'line-through' : 'none',
            clipPath: `inset(-20% ${(1 - w) * 100}% -20% -5%)`,
            opacity: clamp(p * 4),
          }}>{item.text}</div>
        </div>,
      );
    } else if (item.kind === 'card') {
      const fadeOut = item.until ? 1 - ease((t - (end - 0.4)) / 0.4) : 1;
      cards.push(
        <div key={i} style={{
          position: 'absolute', left: DESIGN_W / 2, top: DESIGN_H / 2, transform: 'translate(-50%, -50%)',
          background: colours.panel, border: `6px solid ${colours.line}`, borderRadius: 40, padding: '60px 110px',
          fontFamily: type.family, fontSize: SIZES.big, lineHeight: item.text.includes('\n') ? type.leading : SINGLE_LINE_HEIGHT, color: colours.ink, opacity: ease(p) * fadeOut, whiteSpace: 'pre',
        }}>{item.text}</div>,
      );
    } else {
      const w = 9;
      const path = (d: string, key: string, extra: Record<string, unknown> = {}) => (
        <path key={key} d={d} pathLength={1} fill="none" stroke={colour} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
          strokeDasharray="1 1" strokeDashoffset={1 - ease(p)} {...extra} />
      );
      if (item.kind === 'rule') strokes.push(path(`M${item.x} ${item.y} L${item.x2} ${item.y2}`, `s${i}`));
      else if (item.kind === 'arrow') {
        const a = Math.atan2(item.y2 - item.y, item.x2 - item.x);
        const h = 34;
        const hx = (d: number) => item.x2 - h * Math.cos(a + d);
        const hy = (d: number) => item.y2 - h * Math.sin(a + d);
        strokes.push(path(`M${item.x} ${item.y} L${item.x2} ${item.y2} M${hx(0.5)} ${hy(0.5)} L${item.x2} ${item.y2} L${hx(-0.5)} ${hy(-0.5)}`, `s${i}`));
      } else if (item.kind === 'cross') {
        strokes.push(path(`M${item.x} ${item.y} L${item.x2} ${item.y2} M${item.x2} ${item.y} L${item.x} ${item.y2}`, `s${i}`));
      } else if (item.kind === 'ring') {
        const cx = item.x, cy = item.y, rx = item.x2, ry = item.y2;
        strokes.push(path(`M${cx - rx} ${cy} A${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}`, `s${i}`));
      } else if (item.kind === 'approx') {
        const s = item.x2;
        const wave = (dy: number) => `M${item.x} ${item.y + dy} Q${item.x + s / 4} ${item.y + dy - s / 5} ${item.x + s / 2} ${item.y + dy} T${item.x + s} ${item.y + dy}`;
        strokes.push(path(`${wave(0)} ${wave(s / 3)}`, `s${i}`));
      } else if (item.kind === 'check') {
        const s = item.x2;
        strokes.push(path(`M${item.x} ${item.y} L${item.x + s * 0.35} ${item.y + s * 0.4} L${item.x + s} ${item.y - s * 0.45}`, `s${i}`));
      }
    }
  });

  const scale = width / DESIGN_W;
  return (
    <div style={{ width, height, background: colours.board, position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: DESIGN_W, height: DESIGN_H, position: 'absolute', left: 0, top: 0, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        {nodes}
        <svg width={DESIGN_W} height={DESIGN_H} viewBox={`0 0 ${DESIGN_W} ${DESIGN_H}`} style={{ position: 'absolute', left: 0, top: 0 }}>{strokes}</svg>
        {cards}
      </div>
    </div>
  );
};
