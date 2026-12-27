// Counts words, characters, sentences and reading time of the note or of the selection.

// Chinese, Japanese and Korean are counted by character, everything else by word.
const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";
const TOKEN = new RegExp(`([${CJK}])|(?:(?![${CJK}])[\\p{L}\\p{N}])+(?:['’.,-](?:(?![${CJK}])[\\p{L}\\p{N}])+)*`, "gu");
const STOP = /[.!?。！？…]+["'”’)\]»]*(?=\s|$)|[。！？]+/g;
const ENDS = /[.!?。！？…]["'”’)\]»*_]*\s*$/;
const AT_WORD = /[\p{L}\p{N}]/u;
// 230 words a minute, and 450 Chinese, Japanese or Korean characters.
const WORDS_A_MINUTE = 230;
const CHARACTERS_A_MINUTE = 450;

/** What the note says, without the properties at its top. */
function body(text) {
	if (!text.startsWith("---\n")) return text;
	const end = text.indexOf("\n---", 3);
	if (end < 0) return text;
	const after = text.indexOf("\n", end + 1);
	return after < 0 ? "" : text.slice(after + 1);
}

/** What each paragraph came to when it was last counted, so that a key counts only the one it is in. */
let counted = new Map();

function count(text) {
	const total = { words: 0, cjk: 0, characters: 0, sentences: 0 };
	const now = new Map();
	text.split(/(\n[ \t>]*\n)/).forEach((block, at) => {
		// What is between two paragraphs has only spaces and marks to count.
		if (at % 2) {
			total.characters += block.length - 2;
			return;
		}
		const found = now.get(block) ?? counted.get(block) ?? countBlock(block);
		now.set(block, found);
		for (const key in total) total[key] += found[key];
	});
	counted = now;
	return total;
}

function countBlock(text) {
	let words = 0;
	let cjk = 0;
	TOKEN.lastIndex = 0;
	for (let found = TOKEN.exec(text); found; found = TOKEN.exec(text)) {
		words++;
		if (found[1]) cjk++;
	}
	let characters = text.length;
	for (let at = 0; at < text.length; at++) {
		const code = text.charCodeAt(at);
		if (code === 10 || code === 13) characters--;
		else if (code >= 0xdc00 && code <= 0xdfff && at > 0) {
			const before = text.charCodeAt(at - 1);
			if (before >= 0xd800 && before <= 0xdbff) characters--;
		}
	}
	return { words, cjk, characters, sentences: sentences(text) };
}

/** Stops of sentences. A paragraph that does not end in one counts as a sentence too. */
function sentences(block) {
	if (!AT_WORD.test(block)) return 0;
	let total = 0;
	STOP.lastIndex = 0;
	while (STOP.test(block)) total++;
	return ENDS.test(block) ? total : total + 1;
}

function minutes({ words, cjk }) {
	return (words - cjk) / WORDS_A_MINUTE + cjk / CHARACTERS_A_MINUTE;
}

function plural(number, one) {
	return `${grouped(number)} ${number === 1 ? one : `${one}s`}`;
}

/** The number written with spaces between thousands, so a long one stays readable. */
function grouped(number) {
	return String(number).replace(/\B(?=(\d{3})+$)/g, "\u2009");
}

function goalOf(settings) {
	const goal = Math.floor(Number(String(settings.goal ?? "").trim()));
	return goal > 0 ? goal : 0;
}

function describe(editor) {
	const { settings } = propo;
	const { text, from, to } = editor.selection;
	const selected = from !== to;
	// A selection is counted by itself, and leaves what is remembered of the note.
	const kept = counted;
	const found = count(selected ? text : body(editor.text));
	if (selected) counted = kept;
	const parts = [];
	const goal = selected ? 0 : goalOf(settings);
	if (settings.words) {
		parts.push(goal ? `${grouped(found.words)} of ${grouped(goal)} words` : plural(found.words, "word"));
	}
	if (settings.characters) parts.push(plural(found.characters, "character"));
	if (settings.sentences) parts.push(plural(found.sentences, "sentence"));
	if (settings.time && found.words) {
		const rounded = Math.round(minutes(found));
		parts.push(rounded < 1 ? "under 1 min read" : `${rounded} min read`);
	}
	if (!parts.length) return "";
	return (selected ? "Selected: " : "") + parts.join(" · ");
}

propo.status(describe);
