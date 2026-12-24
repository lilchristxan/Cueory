/**
 * Pure logic for sharing achievements (Task 103, D-pending). Share text, links and card images carry nothing personal:
 * no name, email, puzzle answer or tracking value. Game names come only from src/config/games.ts (D-66, D-67).
 */
import { dailyGames, gameName, type DailyGame } from '../config/games';
import { gamePages } from '../config/game-pages';

export const SHARE_STYLES = ['scene', 'ivory', 'bronze-coin'] as const;
export type ShareStyle = (typeof SHARE_STYLES)[number];

export type GameId = DailyGame['id'];
export const GAME_IDS: readonly GameId[] = dailyGames.map((game) => game.id);
export type ShareToolId = GameId | 'study';

/** The name a student sees for each card style, like Spotify's share sheet (Christian, 2026-11-01). */
export const STYLE_LABELS: Record<ShareStyle, string> = {
  scene: 'scene',
  ivory: 'editorial',
  'bronze-coin': 'coin',
};

/** Where a share link lands: the exact tool it came from. Each game has its own page (2026-11-17). */
export const TOOL_PATHS: Record<ShareToolId, string> = {
  ...gamePages,
  study: '/learn/study-skills',
};

/** The name used in the share line: a game's visible name from the settings, or the study area. */
export function toolName(tool: ShareToolId): string {
  return tool === 'study' ? 'study skills' : gameName(tool);
}

/** Path to the static card image for a tool and style (built by scripts/build-share-cards.mjs). */
export function shareImagePath(tool: ShareToolId, style: ShareStyle): string {
  const group = tool === 'study' ? 'study' : 'games';
  return `/share/${group}-${style}.png`;
}

/**
 * Widths of the small WebP previews the share sheet shows (scripts/build-share-previews.mjs): enough for its card
 * (--container-share-card, at most 280 CSS px) on 1x and 2x screens, and on 3x screens.
 */
export const SHARE_PREVIEW_WIDTHS = [560, 840] as const;

/** A card's preview image at one of SHARE_PREVIEW_WIDTHS. The file that is shared stays the full PNG. */
export function sharePreviewPath(tool: ShareToolId, style: ShareStyle, width: (typeof SHARE_PREVIEW_WIDTHS)[number]): string {
  return shareImagePath(tool, style).replace(/^\/share\/(.+)\.png$/, `/share/previews/$1-${width}.webp`);
}

/** The file name a shared card image gets. */
export function shareFileName(tool: ShareToolId, style: ShareStyle): string {
  return `cueory-${shareImagePath(tool, style).slice('/share/'.length)}`;
}

/** Absolute link to the tool, with no tracking parameters. */
export function buildShareUrl(tool: ShareToolId, siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, '')}${TOOL_PATHS[tool]}`;
}

/** The short share line, in the lowercase brand voice for social copy (D-47). Nothing personal. */
export function buildShareText(tool: ShareToolId): string {
  return `i'm studying with ${toolName(tool)} on cueory.`;
}

/** A plain X post link (no SDK, no script): the text and the link as separate parameters. */
export function xIntentUrl(text: string, url: string): string {
  return `https://x.com/intent/post?${new URLSearchParams({ text, url })}`;
}

/** The parts of `navigator` that sharing uses, so tests can pass a stand-in. */
export interface ShareTarget {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
}

/** Whether the Web Share API is there at all (text and link). */
export function canNativeShare(target: ShareTarget | undefined): boolean {
  return typeof target?.share === 'function';
}

/** Whether this browser can share an image file through the Web Share API. */
export function canShareFile(target: ShareTarget | undefined, file: File): boolean {
  if (!canNativeShare(target) || typeof target?.canShare !== 'function') return false;
  try {
    return target.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function canShareFiles(target: ShareTarget | undefined): boolean {
  return canShareFile(target, new File([new Uint8Array(1)], 'cueory.png', { type: 'image/png' }));
}

/** Fetches a card image and turns it into a File for sharing; null if anything goes wrong. */
export async function loadCardFile(fetcher: typeof fetch, path: string, name: string): Promise<File | null> {
  try {
    const response = await fetcher(path);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new File([blob], name, { type: 'image/png' });
  } catch {
    return null;
  }
}

/**
 * What to hand to navigator.share: the selected card's image with the text and link when the browser can share that
 * file, otherwise just the text and link.
 */
export function buildShareData(
  target: ShareTarget,
  base: { title: string; text: string; url: string },
  file: File | null,
): ShareData {
  if (file && canShareFile(target, file)) return { ...base, files: [file] };
  return { ...base };
}

export type ShareOutcome = 'shared' | 'cancelled' | 'unavailable' | 'failed';
export type FileShareOutcome = ShareOutcome | 'copied';

/** Opens the system share sheet. Never throws: closing the sheet is 'cancelled', any other error is 'failed'. */
export async function runShare(target: ShareTarget, data: ShareData): Promise<ShareOutcome> {
  if (typeof target.share !== 'function') return 'unavailable';
  try {
    await target.share(data);
    return 'shared';
  } catch (error) {
    return (error as { name?: unknown } | null)?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

/**
 * Shares the result only when this browser accepts the story image. Missing, false or throwing file capability copies
 * the exact approved line instead of opening a text-only system share sheet.
 */
export async function shareFileOrCopy(
  target: ShareTarget,
  base: { title: string; text: string; url: string },
  file: File | null,
  copy: (text: string) => Promise<unknown> | unknown,
): Promise<FileShareOutcome> {
  if (!file || !canShareFile(target, file)) {
    await copy(base.text);
    return 'copied';
  }
  const outcome = await runShare(target, { ...base, files: [file] });
  if (outcome === 'shared' || outcome === 'cancelled') return outcome;
  await copy(base.text);
  return 'copied';
}

/** Instant scrolling when the visitor asked for reduced motion, smooth otherwise. */
export function scrollBehavior(matchMediaFn: ((query: string) => { matches: boolean }) | undefined): ScrollBehavior {
  try {
    return matchMediaFn?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  } catch {
    return 'auto';
  }
}

/** How far to scroll a row so a card sits in its middle (the row must be the card's offset parent). */
export function centeredScrollLeft(row: { clientWidth: number }, card: { offsetLeft: number; offsetWidth: number }): number {
  return Math.max(0, card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2);
}

/** Plain platform share-page links. No SDK, script, tracker or account token is loaded. */
export type SharePlatform = 'facebook' | 'x' | 'threads' | 'reddit' | 'whatsapp';

export function platformShareUrl(platform: SharePlatform, text: string, url: string): string {
  const combined = `${text} ${url}`;
  switch (platform) {
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?${new URLSearchParams({ u: url })}`;
    case 'x':
      return xIntentUrl(text, url);
    case 'threads':
      return `https://www.threads.com/intent/post?${new URLSearchParams({ text, url })}`;
    case 'reddit':
      return `https://www.reddit.com/submit?${new URLSearchParams({ url, title: text })}`;
    case 'whatsapp':
      return `https://wa.me/?${new URLSearchParams({ text: combined })}`;
  }
}

export interface StoryImageInput {
  name: string;
  date: string;
  result: string;
  /** Optional approved wordmark asset for a game. */
  wordmarkPath?: string;
}

export interface StoryTextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
}

export interface StoryTextFitOptions {
  maxWidth: number;
  maxLines: number;
  startSize: number;
  minSize: number;
  lineHeightRatio: number;
  measure: (text: string, fontSize: number) => number;
}

/** Fits complete story text without cropping or ellipsizing; null lets the caller use the copy fallback. */
export function fitStoryText(text: string, options: StoryTextFitOptions): StoryTextLayout | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || options.maxWidth <= 0 || !Number.isInteger(options.maxLines) || options.maxLines < 1
    || options.minSize <= 0 || options.startSize < options.minSize || options.lineHeightRatio <= 0) return null;
  const words = clean.split(' ');
  for (let fontSize = options.startSize; fontSize >= options.minSize; fontSize -= 2) {
    const lines: string[] = [];
    let line = '';
    let failed = false;
    for (const word of words) {
      if (options.measure(word, fontSize) > options.maxWidth) {
        failed = true;
        break;
      }
      const next = line ? `${line} ${word}` : word;
      if (line && options.measure(next, fontSize) > options.maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (failed) continue;
    if (line) lines.push(line);
    if (lines.length <= options.maxLines) {
      return { lines, fontSize, lineHeight: fontSize * options.lineHeightRatio };
    }
  }
  return null;
}

/** Longest total wait for complete story-image preparation before the copy fallback runs. */
export const STORY_ASSET_TIMEOUT_MS = 4000;

/** Settles with the promise, or rejects once `ms` passes, so a stalled asset can never hang the share flow. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error instanceof Error ? error : new Error(String(error))); },
    );
  });
}

function image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const asset = new Image();
    asset.onload = () => resolve(asset);
    asset.onerror = () => reject(new Error('image could not be loaded'));
    asset.src = url;
  });
}

export interface StoryStepTiming {
  stage: string;
  durationMs: number;
}

export interface StoryRenderDiagnostics {
  outcome: 'ok' | 'null' | 'timeout' | 'error';
  stage: string;
  stageElapsedMs: number;
  totalMs: number;
  steps: StoryStepTiming[];
  error?: string;
}

export interface CreateStoryFileOptions {
  onDiagnostic?: (diagnostics: StoryRenderDiagnostics) => void;
}

/** Tracks per-step timings and active stage during story-image rendering for timeout/failure diagnostics. */
export class StoryStepTracker {
  private readonly totalStart: number;
  private readonly now: () => number;
  private readonly steps: StoryStepTiming[] = [];
  private currentStage = 'init';
  private stageStart: number;

  constructor(now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    this.now = now;
    this.totalStart = now();
    this.stageStart = this.totalStart;
  }

  async run<T>(stage: string, fn: () => Promise<T> | T): Promise<T> {
    this.currentStage = stage;
    this.stageStart = this.now();
    const result = await fn();
    this.steps.push({ stage, durationMs: Math.round(this.now() - this.stageStart) });
    return result;
  }

  snapshot(outcome: StoryRenderDiagnostics['outcome'], error?: string): StoryRenderDiagnostics {
    const current = this.now();
    return {
      outcome,
      stage: this.currentStage,
      stageElapsedMs: Math.round(current - this.stageStart),
      totalMs: Math.round(current - this.totalStart),
      steps: [...this.steps],
      ...(error ? { error } : {}),
    };
  }
}

/** Formats story-image step timings and active stage into one diagnostic line. */
export function formatStoryDiagnostics(diagnostics: StoryRenderDiagnostics): string {
  const completed = diagnostics.steps.map((step) => `${step.stage}:${step.durationMs}ms`).join(', ');
  const errorPart = diagnostics.error ? ` error=${JSON.stringify(diagnostics.error)}` : '';
  return `[cueory:share] story image ${diagnostics.outcome} at stage=${diagnostics.stage} (${diagnostics.stageElapsedMs}ms in stage, ${diagnostics.totalMs}ms total)${errorPart}; completed=[${completed}]`;
}

/** Draws the 1080×1920 story card. The caller bounds this whole renderer with one timeout. */
async function renderStoryFile(input: StoryImageInput, tracker = new StoryStepTracker()): Promise<File | null> {
  const parsed = await tracker.run('tokens', () => {
    const tokens = getComputedStyle(document.documentElement);
    const number = (name: string) => Number.parseFloat(tokens.getPropertyValue(name));
    const page = tokens.getPropertyValue('--color-page').trim();
    const ink = tokens.getPropertyValue('--color-ink').trim();
    const soft = tokens.getPropertyValue('--color-ink-soft').trim();
    const bodyFont = tokens.getPropertyValue('--font-body').trim();
    const displayFont = tokens.getPropertyValue('--font-display').trim();
    const displayWeight = number('--share-story-display-weight');
    const emphasisWeight = number('--share-story-emphasis-weight');
    const siteWeight = number('--share-story-site-weight');
    const width = number('--share-story-width');
    const height = number('--share-story-height');
    const logoWidth = number('--share-story-logo-width');
    const values = [
      width, height, logoWidth, number('--share-story-logo-top'), number('--share-story-label-y'),
      number('--share-story-result-y'), number('--share-story-challenge-y'), number('--share-story-site-y'),
      number('--share-story-label-size'), number('--share-story-result-size'),
      number('--share-story-result-min-size'), number('--share-story-result-max-width'),
      number('--share-story-result-line-height'), number('--share-story-result-max-lines'),
      number('--share-story-challenge-size'), number('--share-story-site-size'),
      number('--share-story-dark-logo'),
      displayWeight, emphasisWeight, siteWeight,
    ];
    const resultSize = number('--share-story-result-size');
    const resultMinSize = number('--share-story-result-min-size');
    const resultMaxWidth = number('--share-story-result-max-width');
    const resultLineHeight = number('--share-story-result-line-height');
    const resultMaxLines = number('--share-story-result-max-lines');
    if (!page || !ink || !soft || !bodyFont || !displayFont || values.some((value) => !Number.isFinite(value))
      || resultMinSize <= 0 || resultMinSize > resultSize || resultMaxWidth <= 0 || resultLineHeight <= 0
      || !Number.isInteger(resultMaxLines) || resultMaxLines < 1
      || [displayWeight, emphasisWeight, siteWeight].some((weight) => !Number.isInteger(weight) || weight < 100 || weight > 900)) return null;
    return {
      number, page, ink, soft, bodyFont, displayFont, displayWeight, emphasisWeight, siteWeight,
      width, height, logoWidth, resultSize, resultMinSize, resultMaxWidth, resultLineHeight, resultMaxLines,
    };
  });
  if (!parsed) return null;
  const { displayWeight, displayFont } = parsed;

  const canvasContext = await tracker.run('canvas', () => {
    const canvas = document.createElement('canvas');
    canvas.width = parsed.width;
    canvas.height = parsed.height;
    const context = canvas.getContext('2d');
    return context ? { canvas, context } : null;
  });
  if (!canvasContext) return null;
  const { canvas, context } = canvasContext;

  await tracker.run('fonts', () => document.fonts.ready);

  const resultLayout = await tracker.run('layout', () => fitStoryText(input.result, {
    maxWidth: parsed.resultMaxWidth,
    maxLines: parsed.resultMaxLines,
    startSize: parsed.resultSize,
    minSize: parsed.resultMinSize,
    lineHeightRatio: parsed.resultLineHeight,
    measure: (text, fontSize) => {
      context.font = `${displayWeight} ${fontSize}px ${displayFont}`;
      return context.measureText(text).width;
    },
  }));
  if (!resultLayout) return null;

  // Match the logo ink to the active page palette: Espresso on Ivory, Ivory on Charcoal.
  const logoPath = parsed.number('--share-story-dark-logo') === 1 ? '/brand/v1/logo-full-dark-960.png' : '/brand/v1/logo-full-light-960.png';
  const logo = await tracker.run('logo', () => image(logoPath));
  const wordmark = input.wordmarkPath
    ? await tracker.run('wordmark', () => image(input.wordmarkPath!))
    : null;

  await tracker.run('drawing', () => {
    const { number, page, ink, soft, bodyFont, displayFont, displayWeight, emphasisWeight, siteWeight, width, height, logoWidth } = parsed;
    context.fillStyle = page;
    context.fillRect(0, 0, width, height);

    const logoTop = number('--share-story-logo-top');
    const logoHeight = (logo.height * logoWidth) / logo.width;
    context.drawImage(logo, (width - logoWidth) / 2, logoTop, logoWidth, logoHeight);

    if (wordmark) {
      const wordmarkWidth = logoWidth;
      const wordmarkHeight = (wordmark.height * wordmarkWidth) / wordmark.width;
      context.drawImage(wordmark, (width - wordmarkWidth) / 2, logoTop + logoHeight * 2, wordmarkWidth, wordmarkHeight);
    }

    context.textAlign = 'center';
    context.fillStyle = soft;
    context.font = `${emphasisWeight} ${number('--share-story-label-size')}px ${bodyFont}`;
    context.fillText(`today's ${input.name} · ${input.date}`, width / 2, number('--share-story-label-y'));

    context.fillStyle = ink;
    context.font = `${displayWeight} ${resultLayout.fontSize}px ${displayFont}`;
    const resultY = number('--share-story-result-y');
    const firstResultY = resultY - ((resultLayout.lines.length - 1) * resultLayout.lineHeight) / 2;
    resultLayout.lines.forEach((line, index) => {
      context.fillText(line, width / 2, firstResultY + index * resultLayout.lineHeight);
    });

    context.font = `${emphasisWeight} ${number('--share-story-challenge-size')}px ${bodyFont}`;
    context.fillText('can you beat me?', width / 2, number('--share-story-challenge-y'));
    context.fillStyle = soft;
    context.font = `${siteWeight} ${number('--share-story-site-size')}px ${bodyFont}`;
    context.fillText('cueory.app', width / 2, number('--share-story-site-y'));
  });

  const blob = await tracker.run('toBlob', () => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')));
  return blob ? new File([blob], `cueory-${input.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-story.png`, { type: 'image/png' }) : null;
}

/** Draws the story card after the visitor taps share, with one end-to-end preparation budget. */
export async function createStoryFile(input: StoryImageInput, options?: CreateStoryFileOptions): Promise<File | null> {
  if (typeof document === 'undefined') return null;
  const tracker = new StoryStepTracker();
  try {
    const file = await withTimeout(Promise.resolve().then(() => renderStoryFile(input, tracker)), STORY_ASSET_TIMEOUT_MS);
    if (!file) {
      const diagnostics = tracker.snapshot('null');
      options?.onDiagnostic?.(diagnostics);
      console.warn(formatStoryDiagnostics(diagnostics));
      return null;
    }
    options?.onDiagnostic?.(tracker.snapshot('ok'));
    return file;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostics = tracker.snapshot(message === 'timed out' ? 'timeout' : 'error', message);
    options?.onDiagnostic?.(diagnostics);
    console.warn(formatStoryDiagnostics(diagnostics));
    return null;
  }
}
