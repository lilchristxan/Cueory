/**
 * Saves a builder's CSV to the student's computer. `make` gives the text, or null when it has already said why not. A
 * failure is said in the import and export dialog's own words, because a menu item has no other place to say it.
 */
export async function saveCsv(filename: string, make: () => string | null | Promise<string | null>): Promise<void> {
  try {
    const text = await make();
    if (text === null) return;
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    console.error(error);
    window.alert('The file could not be saved. Try again.');
  }
}
