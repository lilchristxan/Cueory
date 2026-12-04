/** Capitalizes the first letter of learning-page text that the shared study-mode config keeps lowercase for the home page (D-47). */
export function sentenceCase(text: string): string {
  return text.replace(/^[a-z]/, (first) => first.toUpperCase());
}
