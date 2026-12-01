export const MAX_LEAD_ROWS = 20_000;

export function readLeadRows(
  values: unknown[][],
  cellValue: (value: unknown) => string,
): string[][] {
  const rows = values.slice(1);
  if (rows.length > MAX_LEAD_ROWS) {
    throw new Error(`Lead sheets may contain no more than ${MAX_LEAD_ROWS.toLocaleString()} data rows.`);
  }
  return rows.map(row => row.map(cellValue));
}
