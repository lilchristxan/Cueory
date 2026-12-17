/**
 * Conventional colours for anatomical parts (Christian, 2026-11-27: "use the conventional colors like arteries are red
 * and veins are blue, don't impose our theme colors on them").
 *
 * The convention, as published (looked up, not written from memory):
 *   - red arteries, blue veins, yellow nerves: "The established convention of red for arteries, blue for veins, and
 *     yellow for nerves" (Alberta Medical Association, "Red, blue and yellow: the use of color in anatomical
 *     illustration", 2015, https://www.albertadoctors.org/5683.aspx).
 *   - the colour follows the oxygen in the blood, so the pulmonary vessels are the other way round: pulmonary arteries
 *     blue, pulmonary veins red (DocCheck, "Artery and vein", https://www.doccheck.com/en/detail/photos/6573-artery-and-vein;
 *     Delta Education, "Improving visual learning in anatomy", https://delta-sci.com/blog/improving-visual-anatomy-learning).
 *   - brown muscles, white and beige bones (Delta Education, same page).
 *   - organs (Christian, 2026-11-28: "use conventional colors for all anatomical parts ... like white for bones,
 *     pink/salmon on the brain"; the brand colours were hard to see on the models). White bones and a salmon-pink brain
 *     are his words. Every other organ colour is copied from a published table, not chosen here: 3D Slicer's "2010
 *     Generic Anatomy Colors" (Halle, Talos, Kikinis, Pieper, Aucoin; https://www.slicer.org/wiki/Slicer3:2010_GenericAnatomyColors),
 *     the default colour table of a widely used medical imaging program. The rgb values are in src/styles/tokens.css
 *     beside each `--anatomy-*` token.
 *   - Christian's own reference (2026-11-28): Servier Medical Art (https://smart.servier.com, CC BY 4.0). For the parts
 *     its illustrations show (lungs, airway cartilage, kidney, ureter, liver, gallbladder, esophagus, intestines) the colour is
 *     sampled from the illustration itself and replaces the table's value. Only colours were read from the artwork;
 *     no Servier image is used on the site by this change.
 *
 * Contrast (Christian, 2026-11-28): every colour must be easy to see on the black and on the white stage, and parts
 * shown together must be easy to tell apart. The white stage re-points the pale colours to darker shades of the same
 * hue (tokens.css, `.lab-page[data-stage='white']`); tests/unit/anatomy-colours.test.ts measures both.
 *
 * Which part is which is read from the words in the data (content/visuals/anatomy-*.json: each structure's name and
 * group, and its system), never decided here from anatomy. That makes this a DRAFT colouring: a vessel whose name does
 * not say what it is, or a pulmonary vessel named without the word, can come out wrong, and Christian reviews it with
 * the labels. To change a colour, edit the tokens (`--anatomy-*` in src/styles/tokens.css); to change which words mean
 * what, edit the lists below.
 */

export type AnatomyTint =
  | 'artery' | 'vein' | 'nerve' | 'muscle'
  | 'bone' | 'cartilage' | 'brain' | 'whiteMatter' | 'csf' | 'heart' | 'atrium' | 'ventricle' | 'valve' | 'lung' | 'airway' | 'kidney' | 'ureter' | 'bladder' | 'urethra' | 'skin'
  | 'liver' | 'stomach' | 'esophagus' | 'duodenum' | 'smallBowel' | 'colon' | 'pancreas' | 'gallbladder' | 'biliary';

/** The colour token for each tint. A structure with no tint keeps the lab's model colour. */
export const TINT_TOKEN: Record<AnatomyTint, string> = {
  artery: '--anatomy-artery',
  vein: '--anatomy-vein',
  nerve: '--anatomy-nerve',
  muscle: '--anatomy-muscle',
  bone: '--anatomy-bone',
  cartilage: '--anatomy-cartilage',
  brain: '--anatomy-brain',
  whiteMatter: '--anatomy-white-matter',
  csf: '--anatomy-csf',
  heart: '--anatomy-heart',
  atrium: '--anatomy-atrium',
  ventricle: '--anatomy-ventricle',
  valve: '--anatomy-valve',
  lung: '--anatomy-lung',
  airway: '--anatomy-airway',
  kidney: '--anatomy-kidney',
  ureter: '--anatomy-ureter',
  bladder: '--anatomy-bladder',
  urethra: '--anatomy-urethra',
  skin: '--anatomy-skin',
  liver: '--anatomy-liver',
  stomach: '--anatomy-stomach',
  esophagus: '--anatomy-esophagus',
  duodenum: '--anatomy-duodenum',
  smallBowel: '--anatomy-small-bowel',
  colon: '--anatomy-colon',
  pancreas: '--anatomy-pancreas',
  gallbladder: '--anatomy-gallbladder',
  biliary: '--anatomy-biliary',
};

const ARTERY_WORDS = /\b(artery|arteries|arterial|aorta|aortic)\b/;
const VEIN_WORDS = /\b(vein|veins|venous|vena cava|venae cavae|vena)\b/;
const NERVE_WORDS = /\b(nerve|nerves|ganglion|ganglia|plexus)\b/;
const PULMONARY_WORDS = /\bpulmonary\b/;

/** The system keys (the end of each, e.g. "anatomy-lungs") that set a colour for everything in them. */
const LUNG_SYSTEM = /(^|-)lungs$/;
const MUSCLE_SYSTEM = /(^|-)muscle$/;
const NERVE_SYSTEM = /(^|-)nerves$/;
const BONE_SYSTEM = /(^|-)skeleton(-|$)/;
const BRAIN_SYSTEM = /(^|-)nervous$/;
const HEART_SYSTEM = /(^|-)heart$/;
const KIDNEY_SYSTEM = /(^|-)kidneys$/;
const DIGESTIVE_SYSTEM = /(^|-)digestive$/;
const SKIN_SYSTEM = /(^|-)skin$/;

/** Organ words, read from a structure's own name first and its group second. Order matters: the first match wins. */
const CARTILAGE_WORDS = /\b(cartilage|cartilages|cartilaginous)\b/;
/** Inside the brain and spinal cord: the fluid spaces and the white matter have their own published colours. */
const BRAIN_WORDS: [RegExp, AnatomyTint][] = [
  [/\b(ventricle|ventricles|aqueduct|central canal)\b/, 'csf'],
  [/\bwhite matter\b/, 'whiteMatter'],
];
/** Inside the heart: valves, chambers and the pulmonary trunk (which carries oxygen-poor blood, so it takes the vein blue). */
const HEART_PARTS: [RegExp, AnatomyTint][] = [
  [/\bpulmonary trunk\b/, 'vein'],
  [/\b(valve|valves|leaflet|cusp)\b/, 'valve'],
  [/\b(atrium|atria)\b/, 'atrium'],
  [/\b(ventricle|ventricles|ventricular)\b/, 'ventricle'],
];
const AIRWAY_WORDS = /\b(trachea|tracheal|bronchus|bronchi|bronchial)\b/;
const URINARY_WORDS: [RegExp, AnatomyTint][] = [
  [/\burethra\b/, 'urethra'],
  [/\bureter\b/, 'ureter'],
  [/\bbladder\b/, 'bladder'],
];
const DIGESTIVE_WORDS: [RegExp, AnatomyTint][] = [
  [/\bgallbladder\b/, 'gallbladder'],
  [/\b(biliary|bile|hepatic duct)\b/, 'biliary'],
  [/\b(pancreas|pancreatic)\b/, 'pancreas'],
  [/\b(esophagus|esophageal)\b/, 'esophagus'],
  [/\b(stomach|gastric)\b/, 'stomach'],
  [/\b(duodenum|duodenal)\b/, 'duodenum'],
  [/\b(large intestine|colon|colic|appendix|taenia|cecum|rectum)\b/, 'colon'],
  [/\b(jejunum|ileum|ileocecal|small intestine|intestine)\b/, 'smallBowel'],
  [/\b(liver|hepatic|hepatovenous|caudate)\b/, 'liver'],
];

function firstMatch(rules: [RegExp, AnatomyTint][], own: string, words: string): AnatomyTint | null {
  for (const [pattern, tint] of rules) if (pattern.test(own)) return tint;
  for (const [pattern, tint] of rules) if (pattern.test(words)) return tint;
  return null;
}

/**
 * The conventional tint for one structure, or null to keep the lab's own model colour.
 * `name` and `group` are the structure's own words from the data file; `systemKey` is its system's key.
 */
export function conventionalTint(systemKey: string, name: string, group: string | undefined): AnatomyTint | null {
  const own = name.toLowerCase();
  const words = `${own} ${(group ?? '').toLowerCase()}`;
  // A structure's own name decides before its group's name does.
  const artery = ARTERY_WORDS.test(own) || (!VEIN_WORDS.test(own) && ARTERY_WORDS.test(words));
  const vein = !artery && VEIN_WORDS.test(words);
  if (artery || vein) {
    // The pulmonary vessels carry the other kind of blood, so they take the other colour.
    const pulmonary = PULMONARY_WORDS.test(words) || LUNG_SYSTEM.test(systemKey);
    return artery === pulmonary ? 'vein' : 'artery';
  }
  if (NERVE_WORDS.test(words) || NERVE_SYSTEM.test(systemKey)) return 'nerve';
  if (MUSCLE_SYSTEM.test(systemKey)) return 'muscle';
  // Bones, the brain and the organs: by system, with an organ's own word deciding inside a system that holds several.
  if (BONE_SYSTEM.test(systemKey)) return CARTILAGE_WORDS.test(words) ? 'cartilage' : 'bone';
  if (BRAIN_SYSTEM.test(systemKey)) return firstMatch(BRAIN_WORDS, own, words) ?? 'brain';
  if (HEART_SYSTEM.test(systemKey)) return firstMatch(HEART_PARTS, own, own) ?? 'heart';
  if (LUNG_SYSTEM.test(systemKey)) return AIRWAY_WORDS.test(words) ? 'airway' : 'lung';
  if (KIDNEY_SYSTEM.test(systemKey)) return firstMatch(URINARY_WORDS, own, words) ?? 'kidney';
  if (DIGESTIVE_SYSTEM.test(systemKey)) return firstMatch(DIGESTIVE_WORDS, own, words) ?? 'liver';
  if (SKIN_SYSTEM.test(systemKey)) return 'skin';
  return null;
}
