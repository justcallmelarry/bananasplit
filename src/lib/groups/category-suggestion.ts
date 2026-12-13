/** An earlier expense as far as the suggestion is concerned. */
export type HistoryExpense = {
	title: string;
	/** The category id, `''` for none. */
	category: string;
	is_reimbursement: boolean;
	/** `YYYY-MM-DD`; with `created` it orders the history so newer expenses count for more. */
	expense_date?: string;
	created?: string;
};

/** The sort key that puts newer expenses first; undated ones keep their list order. */
export const recencyStamp = (expense: HistoryExpense) =>
	`${expense.expense_date ?? ''} ${expense.created ?? ''}`;

/** Orders by `recencyStamp` descending, then by later position first. */
export const newestFirst = (
	a: { at: string; position: number },
	b: { at: string; position: number }
) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.position - a.position);

export type CategorySuggestion = { categoryId: string; votes: number };

export type CategoryIndex = {
	/** Newest first. */
	entries: readonly { words: ReadonlySet<string>; category: string; dated: boolean }[];
	/** In how many of the entries each word occurs. */
	frequency: ReadonlyMap<string, number>;
};

/** How much of the typed title, by weight, an earlier title has to share to count as evidence. */
const MIN_COVERAGE = 0.5;
/** The winning category needs this many times the votes of the next one. */
const MARGIN = 1.5;
/** In a group with more earlier expenses than this, a word in over a quarter of them says little. */
const SMALL_HISTORY = 8;
const COMMON_SHARE = 0.25;
const MIN_TITLE_LENGTH = 3;
/**
 * Of the earlier expenses that match a title, every this-many steps back in time counts half as
 * much, so a group that changed its habit is followed within a few expenses.
 */
const RECENCY_HALF_LIFE = 3;
/** Shorter words ("for", "the", "at") are too often filler to carry a match on their own; not in scripts without spaces, whose words are short. */
const MIN_WORD_LENGTH = 4;

/** Scripts written without spaces between words, where one character already says a lot. */
const UNSPACED =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const segmenter =
	typeof Intl.Segmenter === 'function'
		? new Intl.Segmenter(undefined, { granularity: 'word' })
		: null;

/**
 * A run of letters as words. Scripts without spaces go through the platform's dictionary, with
 * their marks kept (stripping a dakuten would change the word); the rest lose accents.
 */
function wordsOf(run: string): string[] {
	if (segmenter && UNSPACED.test(run)) {
		return [...segmenter.segment(run)]
			.filter((part) => part.isWordLike)
			.map((part) => part.segment);
	}
	return [run.normalize('NFKD').replace(/\p{M}/gu, '')];
}

/**
 * The words of a title: lower case, no accents, letters and digits only, no bare numbers. Chinese,
 * Japanese, Thai and similar text is cut into words with `Intl.Segmenter`, where the platform has
 * it, otherwise such a run counts as one word.
 */
export function titleWords(title: string): Set<string> {
	const words = title
		.normalize('NFC')
		.toLowerCase()
		.split(/[^\p{L}\p{N}\p{M}]+/u)
		.flatMap(wordsOf)
		.filter((word) => word.length >= 2 && !/^\p{N}+$/u.test(word));
	return new Set(words);
}

/** Indexes the categorised expenses of a group; reimbursements and uncategorised ones are skipped. */
export function buildCategoryIndex(history: readonly HistoryExpense[]): CategoryIndex {
	const kept: {
		words: Set<string>;
		category: string;
		dated: boolean;
		at: string;
		position: number;
	}[] = [];
	const frequency = new Map<string, number>();
	history.forEach((expense, position) => {
		if (expense.is_reimbursement || expense.category === '') return;
		const words = titleWords(expense.title);
		if (words.size === 0) return;
		const at = recencyStamp(expense);
		kept.push({
			words,
			category: expense.category,
			dated: expense.expense_date !== undefined,
			at,
			position
		});
		for (const word of words) frequency.set(word, (frequency.get(word) ?? 0) + 1);
	});
	// Entries without a date keep their list order and carry no recency.
	kept.sort(newestFirst);
	return {
		entries: kept.map(({ words, category, dated }) => ({ words, category, dated })),
		frequency
	};
}

/**
 * The category the group used for expenses titled like `title`, or null when the history does not
 * say clearly. Earlier titles that share most of the typed title's words (rare words count for
 * more than common ones) vote for their category, and a category is suggested only when it
 * clearly beats the others and the shared words include one that is not everywhere. Newer
 * matches count for more than older ones, so a changed habit wins over the old one.
 */
export function suggestCategory(index: CategoryIndex, title: string): CategorySuggestion | null {
	const typed = titleWords(title);
	const total = index.entries.length;
	if (title.trim().length < MIN_TITLE_LENGTH || typed.size === 0 || total === 0) return null;

	// A word the group has never used (a new place, a name) counts for half a word seen once.
	const weight = (word: string) => {
		const seen = index.frequency.get(word);
		return seen ? Math.log(1 + total / seen) : Math.log(1 + total) / 2;
	};
	const typedWeight = [...typed].reduce((sum, word) => sum + weight(word), 0);
	const distinctive = (word: string) =>
		(word.length >= MIN_WORD_LENGTH || UNSPACED.test(word)) &&
		(total <= SMALL_HISTORY || (index.frequency.get(word) ?? 0) / total <= COMMON_SHARE);

	const votes = new Map<string, number>();
	const counts = new Map<string, number>();
	let matched = 0;
	for (const { words, category, dated } of index.entries) {
		const shared = [...typed].filter((word) => words.has(word));
		if (shared.length === 0) continue;
		const coverage = shared.reduce((sum, word) => sum + weight(word), 0) / typedWeight;
		if (coverage < MIN_COVERAGE) continue;
		if (coverage < 1 && !shared.some(distinctive)) continue;
		const recency = dated ? 0.5 ** (matched++ / RECENCY_HALF_LIFE) : 1;
		votes.set(category, (votes.get(category) ?? 0) + coverage * recency);
		counts.set(category, (counts.get(category) ?? 0) + 1);
	}

	const ranked = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	if (ranked.length === 0) return null;
	const [best, runnerUp] = ranked;
	if (runnerUp && best[1] < runnerUp[1] * MARGIN) return null;
	return { categoryId: best[0], votes: counts.get(best[0]) ?? 0 };
}
