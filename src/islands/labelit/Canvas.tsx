import { useLayoutEffect, useState, type CSSProperties, type PointerEventHandler, type ReactNode, type Ref } from 'react';
import type { Box, MaskLook, Shape } from './model';

export interface Picture {
  src: string;
  alt: string;
  /** The picture's own size in pixels; only its ratio matters. */
  width: number;
  height: number;
}

/** The "?" is 26 in the rendering, and shrinks to fit a small mask: it fills this much of the mask's shorter side. */
const QUESTION_MAX = 26;
const QUESTION_FILL = 0.6;

export interface Size {
  w: number;
  h: number;
}

/** The size a box has on screen, measured as the browser lays it out. */
function useMeasured(element: HTMLElement | null): Size {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!element) return;
    const read = () => setSize({ w: element.clientWidth, h: element.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return size;
}

/**
 * Puts a piece of the page over the picture, at a box given in shares of the picture. It is positioned through the CSSOM
 * (React's style property), which the content security policy allows; a server-rendered style="" would be blocked.
 */
export function Placed({ box, className, children }: { box: Box; className: string; children?: ReactNode }) {
  const place: CSSProperties = { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` };
  return (
    <div className={className} style={place}>
      {children}
    </div>
  );
}

interface StageProps {
  picture: Picture;
  zoom?: number;
  variant: 'edit' | 'review';
  tool?: string;
  /** Points at the stage so a drag can be turned into shares of the picture. */
  stageRef: (element: HTMLDivElement | null) => void;
  svgRef?: Ref<SVGSVGElement>;
  onPointerDown?: PointerEventHandler<SVGSVGElement>;
  onPointerMove?: PointerEventHandler<SVGSVGElement>;
  onPointerUp?: PointerEventHandler<SVGSVGElement>;
  onPointerCancel?: PointerEventHandler<SVGSVGElement>;
  onDoubleClick?: () => void;
  label: string;
  /** The drawn shapes, in picture pixels of the stage. */
  children: (size: Size) => ReactNode;
  /** Things laid over the picture: the selection frame, badges, the text box. */
  overlay?: ReactNode;
}

/**
 * The picture and everything drawn on it. The stage's size comes from CSS (tokens, zoom and the picture's ratio); the
 * shapes are then drawn in the stage's own pixels so strokes, dashes and the "?" keep a constant size at any zoom.
 */
export function Stage({ picture, zoom = 1, variant, tool, stageRef, svgRef, label, children, overlay, onDoubleClick, ...pointer }: StageProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const size = useMeasured(element);
  const vars = { '--li-aspect': picture.width / picture.height, '--li-zoom': zoom } as CSSProperties;
  return (
    <div
      ref={(node) => {
        setElement(node);
        stageRef(node);
      }}
      className={`li-stage li-stage-${variant}`}
      data-tool={tool}
      style={vars}
    >
      {size.w > 0 && (
        <svg ref={svgRef} className="li-svg" viewBox={`0 0 ${size.w} ${size.h}`} role={variant === 'edit' ? 'group' : 'img'} aria-label={label} onDoubleClick={onDoubleClick} {...pointer}>
          <image href={picture.src} x={0} y={0} width={size.w} height={size.h} preserveAspectRatio="none" />
          {children(size)}
        </svg>
      )}
      {size.w > 0 && overlay}
    </div>
  );
}

/** One shape's geometry in stage pixels, with the class that dresses it. */
export function Geometry({ shape, size, className }: { shape: Shape; size: Size; className: string }) {
  const x = shape.x * size.w;
  const y = shape.y * size.h;
  const w = shape.w * size.w;
  const h = shape.h * size.h;
  if (shape.kind === 'ellipse') return <ellipse className={className} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />;
  if (shape.kind === 'polygon' && shape.points) {
    return <polygon className={className} points={shape.points.map((p) => `${p.x * size.w},${p.y * size.h}`).join(' ')} />;
  }
  return <rect className={className} x={x} y={y} width={w} height={h} rx={4} />;
}

export function TextNode({ shape, size }: { shape: Shape; size: Size }) {
  return (
    <text
      className="li-text"
      x={shape.x * size.w}
      y={(shape.y + shape.h / 2) * size.h}
      textLength={shape.w * size.w}
      lengthAdjust="spacingAndGlyphs"
    >
      {shape.text}
    </text>
  );
}

/** One shape as a card shows it. The asked mask is solid with a "?" and a dashed ring, so colour is never the only cue. */
export function ReviewShape({ shape, size, look }: { shape: Shape; size: Size; look: MaskLook }) {
  if (shape.kind === 'text') return <TextNode shape={shape} size={size} />;
  if (look === 'none') return null;
  if (look === 'plain') return <Geometry shape={shape} size={size} className="li-mask" />;
  if (look === 'outline') return <Geometry shape={shape} size={size} className="li-outline" />;
  return (
    <g data-testid="target-mask">
      <Geometry shape={shape} size={size} className="li-ring" />
      <Geometry shape={shape} size={size} className="li-target" />
      <text
        className="li-question"
        x={(shape.x + shape.w / 2) * size.w}
        y={(shape.y + shape.h / 2) * size.h}
        fontSize={Math.min(QUESTION_MAX, QUESTION_FILL * Math.min(shape.w * size.w, shape.h * size.h))}
        aria-hidden="true"
      >
        ?
      </text>
    </g>
  );
}
