/** Page layout for the printed cut-out sheets (pure logic, unit tested): eight cards a page, two across and four down. */
export const cardsPerSheet = 8;
export const sheetColumns = 2;

export function chunkPairs<T>(items: readonly T[], size: number = cardsPerSheet): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The backs sheet's order. Turning a sheet over left to right swaps the two columns, so each row is reversed: the back
 * of the card in the left column lands behind it on the other side of the paper. A short last row keeps its gap so
 * every card stays behind its own front.
 */
export function mirrorRows<T>(items: readonly T[], columns: number = sheetColumns): Array<T | undefined> {
  const out: Array<T | undefined> = [];
  for (let start = 0; start < items.length; start += columns) {
    const row: Array<T | undefined> = items.slice(start, start + columns);
    while (row.length < columns) row.push(undefined);
    out.push(...row.reverse());
  }
  return out;
}
