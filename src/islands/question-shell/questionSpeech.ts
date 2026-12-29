/** "stem. A: first choice. B: second choice." Letters make the choices easy to follow by ear. */
export function questionSpeech(stem: string, choices: readonly string[] = []): string {
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
  const end = (text: string) => (/[.!?:]$/.test(text) ? text : `${text}.`);
  const parts = [clean(stem)].filter(Boolean).map(end);
  choices.forEach((choice, index) => {
    const words = clean(choice);
    if (words) parts.push(end(`${String.fromCharCode(65 + (index % 26))}: ${words}`));
  });
  return parts.join(' ');
}
