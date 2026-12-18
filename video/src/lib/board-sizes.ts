/**
 * Type sizes in the 1920 x 1080 video canvas. The site's tokens are rem sizes for screens and have no values for a
 * full-HD board, so these live here (kept out of src/styles/tokens.css, which is shared and guarded).
 */
export const SIZES = { title: 96, big: 150, body: 112, label: 56 } as const;
/** Line spacing for a single line of board text; text with more than one line uses the site's minimum from the tokens. */
export const SINGLE_LINE_HEIGHT = 1.2;
