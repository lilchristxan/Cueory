/**
 * The block catalogue of the notebook editor: the words and order of the "Add a block" menu, the "Turn into" lists and the
 * "/" menu. Plain data and string logic only, so it is unit tested without a browser.
 */
export type BlockKind =
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'number'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'divider'
  | 'picture';

export interface BlockOption {
  kind: BlockKind;
  label: string;
  /** Extra words the "/" menu matches, beside the label. */
  keywords: string;
  /** False for blocks a text block cannot be turned into (a divider and a picture hold no text). */
  turnable: boolean;
}

export const blockOptions: readonly BlockOption[] = [
  { kind: 'text', label: 'Text', keywords: 'paragraph plain', turnable: true },
  { kind: 'h1', label: 'Heading 1', keywords: 'h1 title large', turnable: true },
  { kind: 'h2', label: 'Heading 2', keywords: 'h2 subtitle medium', turnable: true },
  { kind: 'h3', label: 'Heading 3', keywords: 'h3 small', turnable: true },
  { kind: 'bullet', label: 'Bulleted list', keywords: 'bullets unordered ul', turnable: true },
  { kind: 'number', label: 'Numbered list', keywords: 'ordered ol', turnable: true },
  { kind: 'todo', label: 'To-do', keywords: 'task checkbox checklist', turnable: true },
  { kind: 'toggle', label: 'Toggle', keywords: 'collapse expand details', turnable: true },
  { kind: 'quote', label: 'Quote', keywords: 'blockquote callout', turnable: true },
  { kind: 'divider', label: 'Divider', keywords: 'line rule separator', turnable: false },
  { kind: 'picture', label: 'Picture', keywords: 'image photo upload', turnable: false },
];

export const turnIntoOptions: readonly BlockOption[] = blockOptions.filter((option) => option.turnable);

export function blockLabel(kind: BlockKind): string {
  return blockOptions.find((option) => option.kind === kind)?.label ?? 'Text';
}

/** The options the "/" menu shows for what has been typed after the slash: every typed word must start a word of the label or keywords. */
export function filterBlocks(query: string, options: readonly BlockOption[] = blockOptions): BlockOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((option) => {
    const haystack = `${option.label} ${option.keywords}`.toLowerCase().split(/[\s-]+/);
    return words.every((word) => haystack.some((candidate) => candidate.startsWith(word)));
  });
}
