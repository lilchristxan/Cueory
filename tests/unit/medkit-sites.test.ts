import { describe, expect, it } from 'vitest';
import { SITE_NAMES, SITE_PLACE, baseOf, mirror, screenSide, sideOf, sitesInView } from '../../src/lib/medkit/sites';
import type { SiteId } from '../../src/lib/medkit/types';

const ALL = Object.keys(SITE_NAMES) as SiteId[];

describe('site names', () => {
  it('names and places every one of the twelve sites', () => {
    expect(ALL).toHaveLength(12);
    expect(Object.keys(SITE_PLACE).sort()).toEqual([...ALL].sort());
    for (const id of ALL) {
      expect(SITE_NAMES[id].length).toBeGreaterThan(3);
      expect(SITE_PLACE[id].length).toBeGreaterThan(3);
    }
  });
  it('uses the agreed wording', () => {
    expect(SITE_NAMES['deltoid-left']).toBe('Left deltoid');
    expect(SITE_NAMES['vastus-lateralis-right']).toBe('Right vastus lateralis');
    expect(SITE_NAMES['ventrogluteal-left']).toBe('Left ventrogluteal');
    expect(SITE_NAMES['abdomen-right']).toBe('Right abdomen');
    expect(SITE_NAMES['upper-arm-back-left']).toBe('Back of the left upper arm');
    expect(SITE_NAMES['thigh-front-right']).toBe('Front of the right thigh');
  });
  it("says the patient's side in every place, matching the name", () => {
    for (const id of ALL) {
      const word = sideOf(id);
      expect(SITE_PLACE[id]).toContain(`patient's ${word}`);
      expect(SITE_NAMES[id].toLowerCase()).toContain(word);
      expect(SITE_NAMES[id].toLowerCase()).not.toContain(word === 'left' ? 'right' : 'left');
    }
  });
  it('has unique names', () => {
    expect(new Set(Object.values(SITE_NAMES)).size).toBe(12);
  });
});

describe('sitesInView', () => {
  it('front view', () => {
    const f = sitesInView('front');
    expect(f).toHaveLength(10);
    for (const b of ['deltoid', 'abdomen', 'thigh-front', 'vastus-lateralis', 'ventrogluteal']) {
      expect(f).toContain(`${b}-left`);
      expect(f).toContain(`${b}-right`);
    }
    expect(f.some((s) => s.startsWith('upper-arm-back'))).toBe(false);
  });
  it('back view', () => {
    const b = sitesInView('back');
    expect([...b].sort()).toEqual(
      ['deltoid-left', 'deltoid-right', 'ventrogluteal-left', 'ventrogluteal-right', 'upper-arm-back-left', 'upper-arm-back-right'].sort(),
    );
  });
  it('lists only real sites, once each', () => {
    for (const v of ['front', 'back'] as const) {
      const s = sitesInView(v);
      expect(new Set(s).size).toBe(s.length);
      for (const id of s) expect(ALL).toContain(id);
    }
  });
});

describe('sides', () => {
  it('sideOf reads the patient side', () => {
    expect(sideOf('deltoid-left')).toBe('left');
    expect(sideOf('thigh-front-right')).toBe('right');
    expect(sideOf('upper-arm-back-left')).toBe('left');
  });
  it('baseOf drops the side', () => {
    expect(baseOf('vastus-lateralis-left')).toBe('vastus-lateralis');
    expect(baseOf('upper-arm-back-right')).toBe('upper-arm-back');
  });
  it('mirror swaps the side and keeps the place', () => {
    expect(mirror('deltoid-left')).toBe('deltoid-right');
    expect(mirror('upper-arm-back-right')).toBe('upper-arm-back-left');
    for (const id of ALL) {
      expect(mirror(mirror(id))).toBe(id);
      expect(mirror(id)).not.toBe(id);
      expect(baseOf(mirror(id))).toBe(baseOf(id));
      expect(sideOf(mirror(id))).not.toBe(sideOf(id));
      expect(SITE_NAMES[mirror(id)]).toBeDefined();
    }
  });
  it("front view: the patient's left is on the viewer's right", () => {
    expect(screenSide('front', 'deltoid-left')).toBe('right');
    expect(screenSide('front', 'deltoid-right')).toBe('left');
    expect(screenSide('front', 'abdomen-left')).toBe('right');
    expect(screenSide('front', 'thigh-front-right')).toBe('left');
  });
  it("back view: the patient's left is on the viewer's left", () => {
    expect(screenSide('back', 'deltoid-left')).toBe('left');
    expect(screenSide('back', 'deltoid-right')).toBe('right');
    expect(screenSide('back', 'upper-arm-back-left')).toBe('left');
    expect(screenSide('back', 'ventrogluteal-right')).toBe('right');
  });
  it('the two views put the same patient side on opposite screen sides', () => {
    for (const id of ['deltoid-left', 'deltoid-right', 'ventrogluteal-left', 'ventrogluteal-right'] as SiteId[]) {
      expect(screenSide('front', id)).not.toBe(screenSide('back', id));
    }
  });
  it('each view puts exactly half its sites on each screen side', () => {
    for (const v of ['front', 'back'] as const) {
      const s = sitesInView(v);
      expect(s.filter((id) => screenSide(v, id) === 'left')).toHaveLength(s.length / 2);
    }
  });
});
