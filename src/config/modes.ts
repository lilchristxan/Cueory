/**
 * The study modes on the home page's "ways to study" merry-go-round (D-50, D-60), in Christian's order. Copy is in the
 * lowercase brand voice (D-47). A mode with a `link` is open now; the rest say "coming soon". Change names, wording or
 * order here; the carousel, its preview and its tests follow.
 *
 * The last three come from the roadmap: label it (Task 4c), adaptive quiz and level test (Task 4b). The video card
 * replaced "lesson": the sentence-by-sentence reader stays inside each lesson as its read-along text.
 */
export interface StudyMode {
  /** Used in the card's address (#mode-…) and to pick its illustration. */
  id:
    | 'video'
    | 'cards'
    | 'learn'
    | 'fill-in'
    | 'matching'
    | 'organizer'
    | 'questions'
    | 'review'
    | 'label-it'
    | 'adaptive-quiz'
    | 'notebook';
  name: string;
  /**
   * The words on its vial's label when they differ from `name`. The practice quiz builder took the learn vial's place on
   * the home page (Christian, 2026-12-06), while each lesson's own learn mode keeps its name on the lesson pages.
   */
  vialLabel?: string;
  text: string;
  /** Where the mode is open now, with the words on its link. */
  link?: { href: string; label: string };
  /** Kept in the code but shown nowhere a student chooses a mode (Christian, 2026-12-06: matching is scrapped for now). */
  hidden?: true;
  /** Links on every build, including the live site that holds the sample lesson back. */
  alwaysOpen?: true;
  /**
   * Its vial on the home page (Task 109): public/vials/vial-<vial>.webp, one of Christian's bottles with a blank
   * label. The label's words are live text in the page, never part of the image.
   */
  vial: StudyVial;
  /** "best for": one or two words, lowercase. Read aloud with the vial's time; not printed on the label. */
  bestFor: string;
  /** The label's "time" line: about how many minutes one sitting takes. */
  time: number;
  /**
   * Four short rows behind the preview's ⓘ, each with its outline icon. They say what the tool does, never what it
   * scores.
   */
  features: readonly [StudyFeature, StudyFeature, StudyFeature, StudyFeature];
}

/** The vial images in public/vials/. `practice-exams` is there too, kept for a later mode (Task 109). */
export type StudyVial =
  | 'video-lessons'
  | 'flashcards'
  | 'learn-mode'
  | 'fill-in'
  | 'matching'
  | 'organizer'
  | 'questions'
  | 'spaced-review'
  | 'label-it'
  | 'adaptive-quiz'
  | 'level-test';

/** The small outline icons beside the preview's feature rows (drawn in ModesCarousel.astro). */
export type StudyFeatureIcon =
  | 'play'
  | 'tap'
  | 'eye'
  | 'text'
  | 'flip'
  | 'sort'
  | 'repeat'
  | 'spark'
  | 'steps'
  | 'type'
  | 'check'
  | 'link'
  | 'clock'
  | 'group'
  | 'list'
  | 'calendar'
  | 'target';

export interface StudyFeature {
  icon: StudyFeatureIcon;
  text: string;
}

const allStudyModes: readonly StudyMode[] = [
  {
    id: 'video',
    name: 'video',
    text: 'watch the short lesson video.',
    vial: 'video-lessons',
    bestFor: 'watch',
    time: 10,
    features: [
      { icon: 'play', text: 'a short video for each lesson' },
      { icon: 'tap', text: 'starts with one tap on its cover' },
      { icon: 'eye', text: 'nothing loads before you tap' },
      { icon: 'text', text: 'read-along text in the lesson' },
    ],
  },
  {
    id: 'cards',
    name: 'cards',
    text: 'flip through the key ideas.',
    link: { href: '/learn/study-skills/cards', label: 'try the cards' },
    vial: 'flashcards',
    bestFor: 'recall',
    time: 5,
    features: [
      { icon: 'flip', text: 'flip a card to check yourself' },
      { icon: 'sort', text: 'sort into know it or still learning' },
      { icon: 'repeat', text: 'still-learning cards come back' },
      { icon: 'spark', text: 'active recall' },
    ],
  },
  {
    id: 'learn',
    name: 'learn',
    text: 'see each card, pick its answer, then type it, until you know them all.',
    vialLabel: 'practice quiz',
    link: { href: '/practice-quiz', label: 'open the practice quiz' },
    // The practice quiz builder is a real page, not a sample lesson: it links on every build. The bottle keeps its picture.
    alwaysOpen: true,
    vial: 'learn-mode',
    bestFor: 'master',
    time: 15,
    features: [
      { icon: 'steps', text: 'three steps: see, pick, type' },
      { icon: 'type', text: 'multiple question styles' },
      { icon: 'repeat', text: 'what you miss comes back' },
      { icon: 'check', text: 'ends when you know every card' },
    ],
  },
  {
    id: 'fill-in',
    name: 'fill-in',
    text: 'recall the missing word.',
    link: { href: '/learn/study-skills/fill-in', label: 'try fill-in' },
    vial: 'fill-in',
    bestFor: 'recall',
    time: 5,
    features: [
      { icon: 'type', text: 'type the missing word' },
      { icon: 'target', text: 'recall it, not just recognize it' },
      { icon: 'text', text: 'one word missing per sentence' },
      { icon: 'spark', text: 'active recall' },
    ],
  },
  {
    id: 'matching',
    hidden: true,
    name: 'matching',
    text: 'pair terms with what they mean.',
    link: { href: '/learn/study-skills/matching', label: 'try matching' },
    vial: 'matching',
    bestFor: 'connect',
    time: 5,
    features: [
      { icon: 'link', text: 'pair each term with its meaning' },
      { icon: 'tap', text: 'pick in either order' },
      { icon: 'eye', text: 'no dragging needed' },
      { icon: 'clock', text: 'no timer' },
    ],
  },
  {
    id: 'organizer',
    name: 'organizer',
    text: 'sort ideas into groups by tapping, typing or dragging.',
    link: { href: '/learn/study-skills/organizer', label: 'try the organizer' },
    vial: 'organizer',
    bestFor: 'group',
    time: 5,
    features: [
      { icon: 'group', text: 'sort ideas into groups' },
      { icon: 'tap', text: 'tap, type or drag' },
      { icon: 'list', text: 'ideas side by side' },
      { icon: 'link', text: 'see how they relate' },
    ],
  },
  {
    id: 'questions',
    name: 'questions',
    text: 'practice questions, each with a rationale.',
    link: { href: '/learn/study-skills/questions', label: 'try the questions' },
    vial: 'questions',
    bestFor: 'apply',
    time: 10,
    features: [
      { icon: 'list', text: 'practice questions' },
      { icon: 'check', text: 'single and select-all styles' },
      { icon: 'text', text: 'a rationale for every choice' },
      { icon: 'eye', text: 'why each one is right or wrong' },
    ],
  },
  {
    id: 'review',
    name: 'review',
    text: 'come back at the right time, paced to your exam date.',
    vial: 'spaced-review',
    bestFor: 'keep it',
    time: 5,
    features: [
      { icon: 'calendar', text: 'cards come back over time' },
      { icon: 'clock', text: 'after a day, three days, a week' },
      { icon: 'target', text: 'paced to your exam date' },
      { icon: 'repeat', text: 'built from the cards you study' },
    ],
  },
  {
    id: 'label-it',
    name: 'label it',
    text: 'uncover the labels on a diagram, one at a time.',
    link: { href: '/learn/study-skills/label-it', label: 'try label it' },
    vial: 'label-it',
    bestFor: 'see it',
    time: 5,
    features: [
      { icon: 'eye', text: 'labels on a diagram are covered' },
      { icon: 'tap', text: 'reveal one or all at once' },
      { icon: 'sort', text: 'mark know it or still learning' },
      { icon: 'spark', text: 'active recall' },
    ],
  },
  {
    id: 'adaptive-quiz',
    name: 'adaptive quiz',
    text: 'questions that follow what you miss.',
    vial: 'adaptive-quiz',
    bestFor: 'weak spots',
    time: 10,
    features: [
      { icon: 'steps', text: 'simple written rules pick the next question' },
      { icon: 'target', text: 'more on what you miss' },
      { icon: 'spark', text: 'harder ones once you have it' },
      { icon: 'list', text: 'built from your own answers' },
    ],
  },
  {
    id: 'notebook',
    name: 'notebook',
    text: 'write your own notes, page by page.',
    // The bottle keeps the level test's picture (public/vials/v2/vial-level-test.webp); only its label words changed.
    vial: 'level-test',
    link: { href: '/notebook', label: 'open the notebook' },
    // The notebook is a real page, not a sample lesson: it links on every build.
    alwaysOpen: true,
    bestFor: 'take notes',
    time: 15,
    features: [
      { icon: 'list', text: 'a page for each course' },
      { icon: 'text', text: 'headings, lists and to-dos' },
      { icon: 'tap', text: 'press / to add a block' },
      { icon: 'check', text: 'works with a keyboard or a thumb' },
    ],
  },
];

/** Every mode a student can choose: the list above without the hidden ones. */
export const studyModes: readonly StudyMode[] = allStudyModes.filter((mode) => !mode.hidden);
