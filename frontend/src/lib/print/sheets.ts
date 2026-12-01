/** Keeps only the sheets the person chose to print (patch 373). `pages` are 0-based sheet numbers; left out (or empty) means every sheet. */
export function onlySheets<T extends { page: number }>(
  sheets: T[],
  pages?: readonly number[],
): T[] {
  if (!pages || pages.length === 0) return sheets
  return sheets.filter((sheet) => pages.includes(sheet.page))
}
