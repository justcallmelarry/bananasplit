/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/**
 * The look of every mail (bananasplit#148): a card on a quiet page with the tile mark and the
 * wordmark, the content, and a footer. Content is a small HTML fragment that uses only `<h1>`,
 * `<p>`, `<p class="note">`, `<p class="link">`, `<a class="btn" href>` and `<a href>`, `<b>`,
 * `<i>`, `<br/>`; `emailHtml` inlines the styles (clients that drop `<style>` still get them) and
 * `emailText` derives the plain-text part. Colours are the tokens of src/app.css as hex, light
 * inline and dark in a `prefers-color-scheme` block for the clients that honour it
 * (src/lib/email-colors.test.ts keeps them equal).
 */

const LIGHT = {
	page: '#f0f1f7', // muted
	card: '#ffffff', // card
	ink: '#1d1a3a', // foreground
	muted: '#5b5b74', // muted-foreground
	border: '#dfe1e9', // border
	lemon: '#f7ea3c', // primary
	lemonInk: '#1d1a3a', // primary-foreground
	link: '#5043a3' // link
};

const DARK = {
	page: '#10101e', // background
	card: '#19182a', // card
	ink: '#f4f2e7', // foreground
	muted: '#afafc4', // muted-foreground
	border: '#222234', // muted
	lemon: '#f7ea3c', // primary
	lemonInk: '#181535', // primary-foreground
	link: '#ede361' // link
};

const FONT = "Outfit,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function escapeHtml(text) {
	return String(text)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

const c = LIGHT;
const STYLES = {
	h1: `margin:0 0 16px;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;color:${c.ink}`,
	p: `margin:0 0 16px;font-size:16px;line-height:1.55;color:${c.ink}`,
	note: `margin:24px 0 0;padding-top:16px;border-top:1px solid ${c.border};font-size:14px;line-height:1.5;color:${c.muted}`,
	link: `margin:0 0 16px;font-size:13px;line-height:1.5;color:${c.muted};word-break:break-all`,
	btn: `display:inline-block;padding:13px 24px;border-radius:12px;background:${c.lemon};color:${c.lemonInk};font-size:16px;font-weight:600;line-height:1.25;text-decoration:none`,
	a: `color:${c.link};text-decoration:underline`
};

/** Adds the class and inline style to each element the fragment format allows. */
function inline(fragment) {
	return String(fragment)
		.replace(/<h1>/g, `<h1 class="h1" style="${STYLES.h1}">`)
		.replace(/<p class="note">/g, `<p class="note" style="${STYLES.note}">`)
		.replace(/<p class="link">/g, `<p class="link" style="${STYLES.link}">`)
		.replace(/<p>/g, `<p class="p" style="${STYLES.p}">`)
		.replace(
			/<a class="btn" /g,
			`<a class="btn" style="${STYLES.btn}" target="_blank" rel="noopener" `
		)
		.replace(/<a href=/g, `<a class="a" style="${STYLES.a}" href=`);
}

const darkCss = (d) =>
	`@media (prefers-color-scheme: dark){` +
	`.page{background:${d.page}!important}` +
	`.card{background:${d.card}!important;border-color:${d.border}!important}` +
	`.h1,.p,.ink{color:${d.ink}!important}` +
	`.note{color:${d.muted}!important;border-color:${d.border}!important}` +
	`.link,.muted{color:${d.muted}!important}` +
	`.a{color:${d.link}!important}` +
	`.btn{background:${d.lemon}!important;color:${d.lemonInk}!important}}`;

/** Text of a fragment: paragraphs on their own lines, a button as `Label: url`. */
function emailText(fragment) {
	return String(fragment)
		.replace(/<a class="btn"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, '$2: $1')
		.replace(/<p class="link">[\s\S]*?<\/p>/g, '')
		.replace(/<br\s*\/?>/g, '\n')
		.replace(/<\/(h1|p)>/g, '\n\n')
		.replace(/<[^>]+>/g, '')
		.replace(/[ \t]*\n[ \t]*/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.trim();
}

/**
 * The whole mail around `fragment`. `appName` and `appUrl` are plain text (escaped here); the
 * first paragraph doubles as the hidden preview line inbox lists show.
 */
function emailHtml(fragment, { appName, appUrl }) {
	const name = escapeHtml(appName || 'bananasplit');
	const url = String(appUrl || '').replace(/\/+$/, '');
	const preview = escapeHtml(emailText(fragment).split('\n\n')[1] || '');
	const home = url ? escapeHtml(url) : '';
	const logo = home
		? `<img src="${home}/icon-192.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px">`
		: '';
	const wordmark =
		name === 'bananasplit'
			? `<span class="ink" style="color:${c.ink}">banana</span><span class="muted" style="color:${c.muted}">split</span>`
			: `<span class="ink" style="color:${c.ink}">${name}</span>`;
	const footer = home
		? `<a class="muted" href="${home}" style="color:${c.muted};text-decoration:underline">${name}</a>`
		: name;
	return [
		'<!doctype html>',
		'<html lang="en"><head><meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width,initial-scale=1">',
		'<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
		`<title>${name}</title>`,
		`<style>${darkCss(DARK)}</style>`,
		'</head>',
		`<body class="page" style="margin:0;padding:0;background:${c.page};font-family:${FONT}">`,
		`<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}</div>`,
		`<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.page}">`,
		'<tr><td align="center" style="padding:32px 16px">',
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">',
		`<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`,
		logo ? `<td style="padding-right:10px">${logo}</td>` : '',
		`<td style="font-family:${FONT};font-size:20px;font-weight:600;letter-spacing:-0.01em">${wordmark}</td>`,
		'</tr></table></td></tr>',
		`<tr><td class="card" style="background:${c.card};border:1px solid ${c.border};border-radius:16px;padding:32px 28px;font-family:${FONT}">`,
		inline(fragment),
		'</td></tr>',
		`<tr><td class="muted" style="padding:20px 4px 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${c.muted}">`,
		`Sent by ${footer}, where friends split expenses.`,
		'</td></tr>',
		'</table></td></tr></table></body></html>'
	].join('\n');
}

/** A `MailerMessage` with the layout and a plain-text part, from the sender in the settings. */
function layoutMessage(app, { to, subject, fragment }) {
	const meta = app.settings().meta;
	return new MailerMessage({
		from: { address: meta.senderAddress, name: meta.senderName },
		to: [{ address: to }],
		subject,
		html: emailHtml(fragment, { appName: meta.appName, appUrl: meta.appURL }),
		text: emailText(fragment)
	});
}

/**
 * The template content of a mail PocketBase rendered: it wraps the template in its own document,
 * so the fragment is the inside of `<body>`. Null when the mail already has this layout.
 */
function templateFragment(html) {
	const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html);
	const fragment = (body ? body[1] : String(html)).trim();
	return /class="card"/.test(fragment) ? null : fragment;
}

/** For the `onMailerRecord*Send` hooks: lays out the rendered template once, then sends. */
function layoutAuthMail(e) {
	const fragment = templateFragment(e.message.html);
	if (fragment !== null) {
		const meta = e.app.settings().meta;
		e.message.html = emailHtml(fragment, { appName: meta.appName, appUrl: meta.appURL });
		e.message.text = emailText(fragment);
	}
	e.next();
}

module.exports = {
	DARK,
	LIGHT,
	emailHtml,
	emailText,
	escapeHtml,
	layoutAuthMail,
	layoutMessage,
	templateFragment
};
