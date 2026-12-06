/** Capitalizes the first letter of learning-page text that the shared study-mode config keeps lowercase for the home page (D-47). */
export function sentenceCase(text: string): string {
  return text.replace(/^[a-z]/, (first) => first.toUpperCase());
}

/** The name of a study mode as a student reads it: sentence case, and the questions mode says what it is. */
export function modeLabel(name: string): string {
  return name === 'questions' ? 'Practice questions' : sentenceCase(name);
}
