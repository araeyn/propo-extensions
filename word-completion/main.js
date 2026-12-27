// Offers words already in the note, those used most first, and words from your own list.

const LETTER = "\\p{L}\\p{N}_";
const WORD_END = new RegExp(`[${LETTER}]+$`, "u");
const INSIDE = new RegExp(`[${LETTER}]`, "u");

function escape(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function listed() {
	return (propo.files["words.txt"] ?? "").split("\n").map((line) => line.trim()).filter((word) => word && !/\s/.test(word));
}

/** Where the caret has to be left alone: code, formulas, properties and web addresses. */
function guarded(editor, line, start) {
	if (editor.code || editor.math) return true;
	const text = editor.text;
	if (text.startsWith("---\n")) {
		const end = text.indexOf("\n---", 3);
		if (end < 0 || start <= end) return true;
	}
	const before = text.slice(line.from, start);
	const token = before.slice(Math.max(before.lastIndexOf(" "), before.lastIndexOf("\t")) + 1);
	return token.includes("://") || token.startsWith("www.") || token.startsWith("#");
}

/** The word before the caret, when the caret is at its end. */
function typing(editor) {
	const { from, to } = editor.selection;
	if (from !== to) return null;
	const next = editor.text[to];
	if (next && INSIDE.test(next)) return null;
	const line = editor.line(to);
	const found = WORD_END.exec(editor.text.slice(Math.max(line.from, to - 60), to));
	if (!found) return null;
	return { word: found[0], start: to - found[0].length, line };
}

/** Each word in the note that begins with `prefix`, with how often it is used, skipping the one being typed. */
function counts(text, prefix, typed) {
	const found = new Map();
	const pattern = new RegExp(`(?<![${LETTER}])${escape(prefix)}[${LETTER}]*(?:['’-][${LETTER}]+)*`, "giu");
	for (const match of text.matchAll(pattern)) {
		if (match.index === typed) continue;
		found.set(match[0], (found.get(match[0]) ?? 0) + 1);
	}
	return found;
}

/** Gives the word the capital the typed letters have. */
function dressed(word, prefix) {
	return prefix[0] !== prefix[0].toLowerCase() && prefix.slice(1) === prefix.slice(1).toLowerCase()
		? word[0].toUpperCase() + word.slice(1) : word;
}

propo.suggest((editor) => {
	const typed = typing(editor);
	const minimum = Number(propo.settings.minimum) || 3;
	if (!typed || [...typed.word].length < minimum) return null;
	if (guarded(editor, typed.line, typed.start)) return null;
	const prefix = typed.word;
	const lower = prefix.toLowerCase();
	// One entry for each spelling in lower case, with the way it is written most often.
	const entries = new Map();
	for (const [word, count] of counts(editor.text, prefix, typed.start)) {
		const key = word.toLowerCase();
		const entry = entries.get(key) ?? { total: 0, best: 0, word };
		entry.total += count;
		if (count > entry.best) {
			entry.best = count;
			entry.word = word;
		}
		entries.set(key, entry);
	}
	for (const word of listed()) {
		const key = word.toLowerCase();
		if (key.startsWith(lower) && !entries.has(key)) entries.set(key, { total: 0, best: 0, word });
	}
	entries.delete(lower);
	if (!entries.size) return null;
	const shown = Number(propo.settings.shown) || 6;
	const items = [...entries.values()]
		.sort((a, b) => b.total - a.total || a.word.length - b.word.length || (a.word < b.word ? -1 : 1))
		.slice(0, shown)
		.map(({ word, total }) => {
			const written = dressed(word, prefix);
			return { label: written, insert: written, detail: total ? String(total) : "list" };
		});
	return { from: typed.start, to: editor.caret, items };
});
