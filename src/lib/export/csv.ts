/** A cell that is already a number as text, so the formula guard must leave it alone. */
export type NumericCell = { numeric: string };
export type CsvCell = string | NumericCell | null;

export const numeric = (text: string): NumericCell => ({ numeric: text });

const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Spreadsheets run a cell that starts with one of these as a formula, so text from users gets a
 * leading apostrophe, which they show as plain text.
 */
export function neutraliseFormula(text: string): string {
	return FORMULA_START.test(text) ? `'${text}` : text;
}

function quote(text: string): string {
	return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function cellText(cell: CsvCell): string {
	if (cell === null) return '';
	if (typeof cell === 'string') return quote(neutraliseFormula(cell));
	return cell.numeric;
}

/** RFC 4180 with CRLF line endings and a UTF-8 byte order mark, which Excel needs for accents. */
export function serializeCsv(rows: readonly (readonly CsvCell[])[]): string {
	return `\uFEFF${rows.map((row) => row.map(cellText).join(',')).join('\r\n')}\r\n`;
}
