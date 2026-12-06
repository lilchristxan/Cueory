import { describe, expect, it } from 'vitest';
import { limitTilt, TILT_POLE_MARGIN } from '../../src/islands/anatomyviews';
import {
  KEY_MAP,
  VIEW_PRESETS,
  canvasKeyAction,
  coverDownloadNote,
  focusFromSearch,
  formatDownloadSize,
  initialSystemKey,
  isViewPreset,
  presetDirection,
  tappableIds,
  tappableRound,
  spreadBlocksSaving,
  SPREAD_SAVE_NOTE,
} from '../../src/islands/anatomyviews';

describe('anatomy lab preset views', () => {
  it('offers the model\'s front, back, both sides and top, each with its own number key', () => {
    expect(VIEW_PRESETS.map((p) => p.id)).toEqual(['front', 'back', 'left', 'right', 'top']);
    expect(new Set(VIEW_PRESETS.map((p) => p.key)).size).toBe(VIEW_PRESETS.length);
    expect(new Set(VIEW_PRESETS.map((p) => p.label)).size).toBe(VIEW_PRESETS.length);
  });

  it('gives every preset a unit direction, with opposite views opposite', () => {
    for (const preset of VIEW_PRESETS) {
      expect(Math.hypot(...presetDirection(preset.id))).toBeCloseTo(1, 9);
    }
    expect(presetDirection('front')).toEqual([0, 0, 1]);
    expect(presetDirection('back')).toEqual([0, 0, -1]);
    expect(presetDirection('left')).toEqual([1, 0, 0]);
    expect(presetDirection('right')).toEqual([-1, 0, 0]);
  });

  it('never puts the top view exactly on the up axis', () => {
    const [x, y, z] = presetDirection('top');
    expect(x).toBe(0);
    expect(y).toBeGreaterThan(0.999);
    expect(z).toBeGreaterThan(0);
  });

  it('recognises only its own preset ids', () => {
    expect(isViewPreset('top')).toBe(true);
    expect(isViewPreset('bottom')).toBe(false);
    expect(isViewPreset(null)).toBe(false);
  });
});

describe('anatomy lab keyboard map', () => {
  const STEP = 0.25;
  const ZOOM = 0.8;

  it('turns and tilts with the arrow keys', () => {
    expect(canvasKeyAction('ArrowLeft', STEP, ZOOM)).toEqual({ kind: 'orbit', yaw: -STEP, pitch: 0 });
    expect(canvasKeyAction('ArrowRight', STEP, ZOOM)).toEqual({ kind: 'orbit', yaw: STEP, pitch: 0 });
    expect(canvasKeyAction('ArrowUp', STEP, ZOOM)).toEqual({ kind: 'orbit', yaw: 0, pitch: -STEP });
    expect(canvasKeyAction('ArrowDown', STEP, ZOOM)).toEqual({ kind: 'orbit', yaw: 0, pitch: STEP });
  });

  it('zooms with plus and minus, shifted or not', () => {
    for (const key of ['+', '=']) expect(canvasKeyAction(key, STEP, ZOOM)).toEqual({ kind: 'zoom', factor: ZOOM });
    for (const key of ['-', '_']) expect(canvasKeyAction(key, STEP, ZOOM)).toEqual({ kind: 'zoom', factor: 1 / ZOOM });
  });

  it('resets with 0 or Home and jumps to a preset with 1 to 5', () => {
    expect(canvasKeyAction('0', STEP, ZOOM)).toEqual({ kind: 'reset' });
    expect(canvasKeyAction('Home', STEP, ZOOM)).toEqual({ kind: 'reset' });
    for (const preset of VIEW_PRESETS) {
      expect(canvasKeyAction(preset.key, STEP, ZOOM)).toEqual({ kind: 'view', preset: preset.id });
    }
  });

  it('leaves every other key to the browser, Tab and Escape included', () => {
    for (const key of ['Tab', 'Escape', 'Enter', ' ', 'a', '6', '9', 'PageDown', 'End']) {
      expect(canvasKeyAction(key, STEP, ZOOM)).toBeNull();
    }
  });

  it('lists every preset key in the keys panel', () => {
    const listed = KEY_MAP.map((row) => row.keys);
    for (const preset of VIEW_PRESETS) expect(listed).toContain(preset.key);
    expect(KEY_MAP.every((row) => row.does.length > 0)).toBe(true);
    expect(new Set(listed).size).toBe(listed.length);
  });
});

describe('anatomy lab download-size notes', () => {
  it('rounds up so a note never promises less than the download', () => {
    expect(formatDownloadSize(1)).toBe('1 KB');
    expect(formatDownloadSize(44_001)).toBe('45 KB');
    expect(formatDownloadSize(999_999)).toBe('1000 KB');
    expect(formatDownloadSize(1_000_000)).toBe('1.0 MB');
    expect(formatDownloadSize(2_310_000)).toBe('2.4 MB');
  });

  it('says nothing for a size it cannot trust', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(formatDownloadSize(bad)).toBeNull();
  });

  it('names the first system and its size on the cover only when both are known', () => {
    expect(coverDownloadNote('[sample system]', 2_310_000)).toBe(
      'loads the 3D viewer, then one body system at a time. the first, [sample system], is a 2.4 MB download.',
    );
    const plain = 'loads the 3D viewer, then one body system at a time.';
    expect(coverDownloadNote(null, 2_310_000)).toBe(plain);
    expect(coverDownloadNote('[sample system]', undefined)).toBe(plain);
    expect(coverDownloadNote('[sample system]', 0)).toBe(plain);
  });
});

describe('anatomy lab lesson links', () => {
  it('reads a system and a structure from the address', () => {
    expect(focusFromSearch('?system=sample-system&structure=FIX003')).toEqual({ system: 'sample-system', structure: 'FIX003' });
    expect(focusFromSearch('?fixture&structure=FIX001')).toEqual({ system: null, structure: 'FIX001' });
    expect(focusFromSearch('')).toEqual({ system: null, structure: null });
  });

  it('ignores anything that is not a well-formed key or id', () => {
    for (const bad of ['../etc', 'Sample', 'a b', '<script>', 'a--b', '-a', 'a-', 'x'.repeat(65)]) {
      expect(focusFromSearch(`?system=${encodeURIComponent(bad)}`).system).toBeNull();
    }
    for (const bad of ['', ' ', 'a b', '<img>', '-FIX', 'javascript:1', 'x'.repeat(65)]) {
      expect(focusFromSearch(`?structure=${encodeURIComponent(bad)}`).structure).toBeNull();
    }
  });

  it('starts on the linked system only when this build has it', () => {
    const keys = ['one', 'two'];
    expect(initialSystemKey(keys, { system: 'two', structure: null })).toBe('two');
    expect(initialSystemKey(keys, { system: 'three', structure: null })).toBe('one');
    expect(initialSystemKey(keys, { system: null, structure: null })).toBe('one');
    expect(initialSystemKey([], { system: 'two', structure: null })).toBe('');
  });
});

describe('tappableIds (a find-it round never asks for an outlined structure that a tap cannot reach)', () => {
  const skin = new Set(['S1']);
  it('leaves the skin out while anything else is showing', () => {
    expect(tappableIds(['S1', 'A', 'B'], skin)).toEqual(['A', 'B']);
  });
  it('keeps the skin when it is the only thing showing, where it is solid and tappable', () => {
    expect(tappableIds(['S1'], skin)).toEqual(['S1']);
  });
  it('keeps everything when there is no outline', () => {
    expect(tappableIds(['A', 'B'], new Set())).toEqual(['A', 'B']);
  });
  it('is empty when nothing is visible', () => {
    expect(tappableIds([], skin)).toEqual([]);
  });
});

describe('saved views and spread structures', () => {
  it('only lets a view be saved while the structures are together', () => {
    expect(spreadBlocksSaving(0)).toBe(false);
    expect(spreadBlocksSaving(0.01)).toBe(true);
    expect(spreadBlocksSaving(1)).toBe(true);
  });
  it('tells the student what to do, in plain words', () => {
    expect(SPREAD_SAVE_NOTE).toBe('bring the structures back together to save a view.');
  });
  it('the lab brings structures together when a view opens and blocks saving while spread', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile('src/islands/AnatomyLab.tsx', 'utf8');
    const open = source.slice(source.indexOf('const openView ='), source.indexOf('const deleteView ='));
    expect(open).toMatch(/changeSpread\(0\);\s*\n\s*scene\.applyCameraState/);
    const save = source.slice(source.indexOf('const saveView ='), source.indexOf('const openView ='));
    expect(save).toContain('spreadBlocksSaving(spread)');
  });
});

describe('tappableRound (a review round shows its queue first)', () => {
  const skin = new Set(['S1']);
  it('drops a queued outlined structure when anything else will be showing', () => {
    expect(tappableRound(['S1', 'A'], ['S1', 'A', 'B'], skin)).toEqual(['A']);
    expect(tappableRound(['S1'], ['S1', 'B'], skin)).toEqual([]);
  });
  it('keeps it when nothing else will be showing, where it is solid and tappable', () => {
    expect(tappableRound(['S1'], ['S1'], skin)).toEqual(['S1']);
  });
  it('agrees with tappableIds for a round over what is visible', () => {
    expect(tappableRound(['S1', 'A'], ['S1', 'A'], skin)).toEqual(tappableIds(['S1', 'A'], skin));
  });
});

describe('the "find it" quiz is gone from the lab', () => {
  it('has no quiz panel, no button that starts one and no "find it" study choice', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const round = readFileSync('src/islands/AnatomyStudyRound.tsx', 'utf8');
    for (const text of ['anatomy-quiz-heading', 'start the quiz', 'stop the quiz', 'guided practice — use the named list', 'startReviewQuiz', 'find it: review queue', 'toggleQuiz']) {
      expect(lab).not.toContain(text);
    }
    expect(round).not.toContain("key: 'find'");
    expect(round).not.toContain("'find it'");
  });
});

describe('settings panel keeps only what the remote control lacks', () => {
  it('drops undo, redo and the anterior, posterior and lateral view buttons', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const more = lab.slice(lab.indexOf('id="lab-more"'), lab.indexOf('compareOptions.length > 0 &&'));
    expect(more).not.toContain('aria-label="undo"');
    expect(more).not.toContain('aria-label="redo"');
    expect(more).toContain('SETTINGS_VIEW_PRESETS.map');
    // Kept because the remote has no such control: tap hides, lying down, recall mode, restore all, top, bottom, focus, reset.
    for (const kept of ['tap hides', 'lying down', 'recall mode', 'restore all', 'focus on selected', 'reset view']) expect(more).toContain(kept);
    expect(lab).toContain("['right', 'top', 'bottom']");
  });
});

describe('the top bar: back chevron, logo in the middle, search and settings', () => {
  it('opens the search over the whole bar and closes it on Escape or blur', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    expect(lab).toContain('onClick={() => setSearchOpen(true)}');
    // Blur closes it, except when focus moves into the results or to the search toggle button.
    expect(lab).toContain('onBlur={(e) => {');
    expect(lab).toContain('e.relatedTarget !== searchButtonRef.current');
    expect(lab).toContain('setSearchOpen(false);');
    expect(lab).toContain("e.key !== 'Escape'");
    expect(lab).toContain('searchButtonRef.current?.focus()');
    // While it is open, only the search field is drawn: no back button, logo, search button or gear.
    const open = lab.slice(lab.indexOf('{searchOpen ? ('), lab.indexOf(') : (', lab.indexOf('{searchOpen ? (')));
    expect(open).toContain('id="anatomy-search"');
    for (const gone of ['anatomy-exit', 'lab-logo', 'aria-label="settings"']) expect(open).not.toContain(gone);
  });

  it('has a plain chevron for back, an icon-only gear named settings, and no "?" or title text', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const css = readFileSync('src/styles/anatomy-lab.css', 'utf8');
    expect(lab).toContain('<BackChevron />');
    expect(lab).not.toContain('<span aria-hidden="true">←</span>');
    expect(lab).toContain('aria-label="settings"');
    expect(lab).not.toContain('title="settings"'); // no hover-only tooltips (touch-affordances)
    expect(lab).toContain('<GearIcon />');
    expect(lab).not.toContain('className="lab-title"');
    expect(lab).not.toContain('<span className="sr-only">keys</span>');
    expect(css).toMatch(/\.lab-topbar \{[^}]*grid-template-columns: 1fr auto 1fr/);
    expect(css).toMatch(/\.lab-back \{[^}]*border: 0;[^}]*background: transparent/);
  });
});

describe('the bottom row and the selected structure\'s icon row', () => {
  it('has bone, learn and remote in one row, and learn is gone from settings', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const dock = lab.slice(lab.indexOf('className={`lab-bar lab-dock'), lab.indexOf('data-testid="anatomy-rail"'));
    expect(dock.indexOf('<BoneIcon />')).toBeLessThan(dock.indexOf('<LearnIcon />'));
    expect(dock.indexOf('<LearnIcon />')).toBeLessThan(dock.indexOf('<RemoteIcon />'));
    expect(dock).not.toContain('>body systems<');
    expect(lab).not.toContain('anatomy-recall-heading');
    expect(lab).not.toContain('start name it');
  });

  it('shows the actions as icons with a label (no hover-only title), plus a bookmark that is filled when on', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const row = lab.slice(lab.indexOf('className="lab-actions mt-3'), lab.indexOf('StudyRoundSide', lab.indexOf('className="lab-actions mt-3')));
    for (const name of ['isolate', 'flag or comment', 'show nearby', 'say it', 'bookmark', 'clear selection']) {
      expect(row).not.toContain(`title="${name}"`);
      expect(row).toContain(`aria-label="${name}"`);
    }
    expect(row).not.toContain('lab-tip-text');
    expect(row).toContain('aria-pressed={isBookmarked(bookmarks, system.key, selected!)}');
    expect(lab).toContain("fill={filled ? 'currentColor' : 'none'}");
  });

  it('settings holds the keys and credits, shortened', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const { SHORTCUT_KEY_MAP } = await import('../../src/islands/anatomyshortcuts');
    expect(lab).toContain('aria-label="keys for the 3D view"');
    expect(lab).toContain('data-testid="anatomy-credits-help"');
    expect(lab).not.toContain('close keys');
    expect(SHORTCUT_KEY_MAP.map((row) => row.does)).toContain('tip head / feet toward you');
    for (const row of SHORTCUT_KEY_MAP) expect(row.does).not.toMatch(/\(|the body/);
  });
});

describe('the body systems tree opens collapsed, level by level', () => {
  it('starts with only the systems and gives each level its own class and token', async () => {
    const { readFileSync } = await import('node:fs');
    const lab = readFileSync('src/islands/AnatomyLab.tsx', 'utf8');
    const css = readFileSync('src/styles/anatomy-lab.css', 'utf8');
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    expect(lab).toContain('const [systemOpen, setSystemOpen] = useState(false);');
    expect(lab).toContain('setFoldedGroups(new Set(named))');
    expect(lab).toContain('(systemOpen || searching) && structuresTree');
    expect(lab).toContain('className="lab-level-1"');
    expect(lab).toContain('className="lab-level-2"');
    for (const t of ['--lab-level-1-size', '--lab-level-2-size', '--lab-level-3-size', '--lab-level-2-indent', '--lab-level-3-indent', '--lab-level-1-marker', '--lab-level-2-marker']) {
      expect(tokens).toContain(t + ':');
      expect(css).toContain(t);
    }
    expect(css).not.toMatch(/\.lab-level-2[^{]*\{[^}]*letter-spacing/);
  });
});

describe('panning the 3D view', () => {
  it('turns on two-finger pan, keeps one finger rotating, and clamps the target', async () => {
    const { readFileSync } = await import('node:fs');
    const scene = readFileSync('src/islands/anatomyscene.ts', 'utf8');
    expect(scene).toContain('controls.enablePan = true;');
    expect(scene).toContain('TWO: THREE.TOUCH.DOLLY_PAN');
    expect(scene).toContain('ONE: THREE.TOUCH.ROTATE');
    expect(scene).toContain('clampPanTarget(');
  });
});

describe('limitTilt (tilting never reaches the poles)', () => {
  it('cuts a step at the margin from either pole', () => {
    expect(limitTilt(Math.PI / 2, 0)).toBeCloseTo(TILT_POLE_MARGIN);
    expect(limitTilt(Math.PI / 2, Math.PI)).toBeCloseTo(Math.PI - TILT_POLE_MARGIN);
    expect(limitTilt(1.2, 1.3)).toBe(1.3);
  });
  it('lets a camera already past the margin move back, never further out', () => {
    expect(limitTilt(0.01, 0.2)).toBe(0.2);
    expect(limitTilt(0.01, 0)).toBe(0.01);
  });
});
