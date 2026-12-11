/** `<group name>-<date>.<extension>`, with anything a file system dislikes turned into a dash. */
export function exportFilename(groupName: string, date: string, extension: 'csv' | 'json'): string {
	const name = groupName
		.normalize('NFC')
		.replace(/[^\p{L}\p{N}._-]+/gu, '-')
		.replace(/^[-.]+|[-.]+$/g, '')
		.slice(0, 80);
	return `${name || 'group'}-${date}.${extension}`;
}
