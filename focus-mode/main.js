// Dims what is outside the paragraph, sentence or section the caret is in.
// The fade is the app's: this only says which parts are dimmed.

const DIM = "light-dark(#00000040, #ffffff40)";
const WINDOW = 3000;
const BEFORE = /[.!?。！？…]+["'”’)\]]*\s+|\n(?=[ \t]*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s))|\n(?<=^[ \t]*#{1,6}[ \t][^\n]*\n)/gm;
const AHEAD = /[.!?。！？…]+["'”’)\]]*(?=\s|$)|\n(?=[ \t]*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s))|\n(?<=^[ \t]*#{1,6}[ \t][^\n]*\n)/gm;
const ABBREVIATION = /(?:^|[\s(])(?:mr|mrs|ms|dr|prof|vs|st|fig|cf|e\.g|i\.e)\.$/i;
const HEADING = /^#{1,6}[ \t]+\S/;
const FENCE = /^[ \t>]*(```|~~~)/;
const BLANK = /^[ \t>]*$/;

let on = propo.settings.start;
let started = propo.settings.start;

/** The line from `from` up to its line break. */
function lineEnd(text, from) {
	const end = text.indexOf("\n", from);
	return end < 0 ? text.length : end;
}

function paragraph(text, at) {
	let from = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
	let to = lineEnd(text, at);
	if (BLANK.test(text.slice(from, to))) return { from, to };
	while (from > 0) {
		const before = text.lastIndexOf("\n", from - 2) + 1;
		if (BLANK.test(text.slice(before, from - 1))) break;
		from = before;
	}
	while (to < text.length) {
		const next = lineEnd(text, to + 1);
		if (BLANK.test(text.slice(to + 1, next))) break;
		to = next;
	}
	return { from, to };
}

/** Whether a lone full stop where `found` begins belongs to an abbreviation. */
function abbreviated(text, found) {
	if (text[found.index] !== "." || text[found.index + 1] === ".") return false;
	return ABBREVIATION.test(text.slice(Math.max(0, found.index - 8), found.index + 1));
}

function sentence(text, at) {
	const whole = paragraph(text, at);
	if (whole.from === whole.to) return whole;
	const note = text.slice(whole.from, whole.to);
	const place = at - whole.from;
	let start = Math.max(0, place - WINDOW);
	BEFORE.lastIndex = start;
	for (let found = BEFORE.exec(note); found && found.index + found[0].length <= place; found = BEFORE.exec(note)) {
		if (!abbreviated(note, found)) start = found.index + found[0].length;
	}
	let end = Math.min(note.length, place + WINDOW);
	AHEAD.lastIndex = Math.max(start, place - 1);
	for (let found = AHEAD.exec(note); found; found = AHEAD.exec(note)) {
		if (found.index > place + WINDOW) break;
		if (abbreviated(note, found)) continue;
		end = found[0] === "\n" ? found.index : found.index + found[0].length;
		break;
	}
	return { from: whole.from + start, to: whole.from + Math.max(start, end) };
}

/** From the heading above to the next heading. */
function section(text, at) {
	let line = 0;
	if (text.startsWith("---\n")) {
		const close = text.indexOf("\n---", 3);
		if (close >= 0) line = lineEnd(text, close + 1) + 1;
	}
	let from = 0;
	let fence = false;
	while (line <= text.length) {
		const end = lineEnd(text, line);
		const content = text.slice(line, end);
		if (FENCE.test(content)) fence = !fence;
		else if (!fence && HEADING.test(content)) {
			if (line <= at) from = line;
			else return { from, to: line - 1 };
		}
		line = end + 1;
	}
	return { from, to: text.length };
}

function region(text, at) {
	const unit = propo.settings.unit;
	return unit === "sentence" ? sentence(text, at) : unit === "section" ? section(text, at) : paragraph(text, at);
}

propo.highlight((editor) => {
	if (!on) return [];
	const text = editor.text;
	if (!text) return [];
	const { from, to } = editor.selection;
	const first = region(text, from);
	const last = from === to ? first : region(text, to);
	const lit = { from: Math.min(first.from, last.from), to: Math.max(first.to, last.to) };
	const dimmed = [];
	if (lit.from > 0) dimmed.push({ from: 0, to: lit.from, color: DIM });
	if (lit.to < text.length) dimmed.push({ from: lit.to, to: text.length, color: DIM });
	return dimmed;
});

propo.addCommand({
	id: "toggle",
	name: "Toggle Focus Mode",
	key: "mod+alt+z",
	run() { on = !on; },
});

// Only a change of this setting turns it on or off again, not the others.
propo.onSettings((settings) => {
	if (settings.start !== started) on = started = settings.start;
});
