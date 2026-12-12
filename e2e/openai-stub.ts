// A stand-in for the OpenAI-compatible provider the receipt feature calls (bananasplit#43).
// Playwright starts it as a `webServer`; the app container reaches it through
// OPENAI_BASE_URL in compose.e2e.yaml. What it answers depends on the width of the picture it is
// shown, so each test picks its outcome by the picture it uploads:
//   width 13: a receipt with nothing on it, width 14: the provider fails, anything else: a receipt.
import { createServer } from 'node:http';

const port = Number(process.env.E2E_OPENAI_PORT ?? 2527);

type Part = { type: string; image_url?: { url: string } };

function widthOf(parts: Part[]): number {
	const url = parts.find((part) => part.type === 'image_url')?.image_url?.url ?? '';
	const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
	return bytes.length >= 24 ? bytes.readUInt32BE(16) : 0;
}

const receipt = {
	amount: 23.45,
	categoryId: 'food-and-drink.groceries',
	date: '2026-03-04',
	title: 'K-Market Kamppi'
};

createServer((req, res) => {
	if (req.url === '/health') return res.end('ok');
	let text = '';
	req.on('data', (chunk) => (text += chunk));
	req.on('end', () => {
		const body = JSON.parse(text || '{}') as { messages?: { content: unknown }[] };
		const parts = body.messages?.at(-1)?.content;
		const width = Array.isArray(parts) ? widthOf(parts as Part[]) : 0;
		if (width === 14) {
			res.statusCode = 500;
			return res.end('{}');
		}
		const answer = width === 13 ? { ...receipt, amount: 0 } : receipt;
		res.setHeader('content-type', 'application/json');
		res.end(
			JSON.stringify({
				choices: [{ message: { role: 'assistant', content: JSON.stringify(answer) } }]
			})
		);
	});
}).listen(port, '0.0.0.0');
