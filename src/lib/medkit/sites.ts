import type { BodyView, SiteId } from './types';

/** Names and places of the injection sites, and which side of the screen each one sits on. Names only: nothing here says which site suits which injection. */

export type Side = 'left' | 'right';

export const SITE_NAMES: Record<SiteId, string> = {
  'deltoid-left': 'Left deltoid',
  'deltoid-right': 'Right deltoid',
  'vastus-lateralis-left': 'Left vastus lateralis',
  'vastus-lateralis-right': 'Right vastus lateralis',
  'ventrogluteal-left': 'Left ventrogluteal',
  'ventrogluteal-right': 'Right ventrogluteal',
  'abdomen-left': 'Left abdomen',
  'abdomen-right': 'Right abdomen',
  'upper-arm-back-left': 'Back of the left upper arm',
  'upper-arm-back-right': 'Back of the right upper arm',
  'thigh-front-left': 'Front of the left thigh',
  'thigh-front-right': 'Front of the right thigh',
};

export const SITE_PLACE: Record<SiteId, string> = {
  'deltoid-left': "Upper arm, patient's left",
  'deltoid-right': "Upper arm, patient's right",
  'vastus-lateralis-left': "Outer thigh, patient's left",
  'vastus-lateralis-right': "Outer thigh, patient's right",
  'ventrogluteal-left': "Side of the hip, patient's left",
  'ventrogluteal-right': "Side of the hip, patient's right",
  'abdomen-left': "Belly, patient's left",
  'abdomen-right': "Belly, patient's right",
  'upper-arm-back-left': "Back of the upper arm, patient's left",
  'upper-arm-back-right': "Back of the upper arm, patient's right",
  'thigh-front-left': "Front of the thigh, patient's left",
  'thigh-front-right': "Front of the thigh, patient's right",
};

const FRONT_BASES = ['deltoid', 'abdomen', 'thigh-front', 'vastus-lateralis', 'ventrogluteal'] as const;
const BACK_BASES = ['upper-arm-back', 'deltoid', 'ventrogluteal'] as const;

function both(bases: readonly string[]): SiteId[] {
  return bases.flatMap((b) => [`${b}-left`, `${b}-right`] as SiteId[]);
}

/** The sites a student can tap in a view, in reading order (left, then right, for each part of the body). */
export function sitesInView(view: BodyView): SiteId[] {
  return both(view === 'front' ? FRONT_BASES : BACK_BASES);
}

/** The patient's side (not the viewer's). */
export function sideOf(id: SiteId): Side {
  return id.endsWith('-left') ? 'left' : 'right';
}

/** The part of the body without its side, for example "deltoid". */
export function baseOf(id: SiteId): string {
  return id.replace(/-(left|right)$/, '');
}

/** The same place on the other side of the body. */
export function mirror(id: SiteId): SiteId {
  return (baseOf(id) + (sideOf(id) === 'left' ? '-right' : '-left')) as SiteId;
}

/**
 * Which side of the screen a site is drawn on. Facing the patient (front view) the patient's left is on the viewer's
 * right; looking at the patient's back, the patient's left is on the viewer's left.
 */
export function screenSide(view: BodyView, id: SiteId): Side {
  const patient = sideOf(id);
  if (view === 'back') return patient;
  return patient === 'left' ? 'right' : 'left';
}
