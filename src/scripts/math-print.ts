/** The print button on the worksheet pages: shown only when scripts run, and it opens the browser's print dialog. */
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-math-print]')) {
  button.hidden = false;
  button.addEventListener('click', () => window.print());
}
