/**
 * Display case for curriculum text. The curriculum files (content/curriculum/) keep titles and objectives lowercase;
 * students see Title Case names and full-sentence objectives. Only capital letters and a final period change, never the wording.
 */
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on', 'or', 'over', 'the', 'to', 'vs', 'via', 'with']);

const upperFirst = (word: string): string => word.replace(/^([("'“‘]*)([a-z])/, (_, lead: string, letter: string) => lead + letter.toUpperCase());

/** A word that already has a capital or a digit (IV, ECG, pH, COPD, 24-hour) is left exactly as written. */
const keep = (word: string): boolean => /[A-Z0-9]/.test(word);

/** Title Case for a unit, topic or lesson name: major words capitalized, small joining words lowercase, acronyms untouched. */
export function titleCase(text: string): string {
  const words = text.split(' ');
  return words.map((word, index) => {
    if (!word || keep(word)) return word;
    const bare = word.replace(/[^a-z]/g, '');
    const first = index === 0 || /[:(]$/.test(words[index - 1] ?? '') || /^\(/.test(word);
    const last = index === words.length - 1;
    if (!first && !last && MINOR.has(bare) && bare === word.replace(/[,;]$/, '')) return word;
    return word.split('-').map((part, partIndex) => {
      if (!part || keep(part)) return part;
      const small = MINOR.has(part.replace(/[^a-z]/g, ''));
      return partIndex > 0 && small ? part : upperFirst(part);
    }).join('-');
  }).join(' ');
}

/** A learning objective as a sentence: capital first letter and a closing period. */
export function objectiveSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const sentence = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : sentence + '.';
}
