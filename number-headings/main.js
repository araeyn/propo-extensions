"use strict";

const LINES = /^[ \t]*(?:#{1,6}(?=[ \t]|$)|`{3,}|~{3,}|\$\$)/gm;
const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];

const separator = () => propo.settings.separator || ".";

function roman(n) {
	if (n >= 4000) return String(n);
	let out = "";
	for (const [value, letters] of ROMAN) {
		while (n >= value) { out += letters; n -= value; }
	}
	return out;
}

/** A, B, … Z, AA, AB, … */
function letters(n) {
	let out = "";
	for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + (n - 1) % 26) + out;
	return out;
}

function first(n) {
	const style = propo.settings.style;
	return style === "I, II, III" ? roman(n) : style === "A, B, C" ? letters(n) : String(n);
}

/** How a number written by this plugin begins a heading, in any of its styles. */
function numberPattern() {
	const sep = separator().replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");
	const head = "(?:\\d+|[IVXLCDM]+|[A-Z]{1,2})";
	return new RegExp(`^(?:${head}(?:${sep}\\d+)+${sep}?|${head}${sep})[ \\t]+`);
}

/** Where the properties at the top of the note end, or 0. */
function propertiesEnd(text) {
	if (!text.startsWith("---\n")) return 0;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text.slice(3));
	return close ? 3 + close.index + close[0].length : 0;
}

/** Whether the properties say not to number this note. */
function turnedOff(text, end) {
	return end > 0 && /^number[ -]headings:[ \t]*["']?(?:off|false|no)["']?[ \t]*$/im.test(text.slice(0, end));
}

/** The changes that make the numbers of every heading right (or take them off): where, how much, and what instead. */
function plan(text, remove) {
	const edits = [];
	const end = propertiesEnd(text);
	if (turnedOff(text, end)) return { edits, off: true, headings: 0 };
	const start = Number(propo.settings.start) || 1;
	const known = numberPattern();
	const sep = separator();
	const counters = [];
	let headings = 0;
	let fence = null;
	let math = false;
	LINES.lastIndex = end;
	for (let m; (m = LINES.exec(text)) !== null;) {
		const at = m.index;
		const mark = m[0].trimStart();
		const stop = text.indexOf("\n", at);
		const line = text.slice(at, stop < 0 ? text.length : stop);
		if (mark[0] === "`" || mark[0] === "~") {
			const info = line.trim();
			if (!fence) fence = { ch: mark[0], size: mark.length };
			else if (mark[0] === fence.ch && mark.length >= fence.size && info === mark) fence = null;
			continue;
		}
		if (fence) continue;
		if (mark === "$$") {
			if (line.split("$$").length % 2 === 0) math = !math;
			continue;
		}
		if (math || line.length - line.trimStart().length > 3) continue;
		const level = mark.length;
		const hash = line.indexOf("#");
		let textAt = hash + level;
		while (line[textAt] === " " || line[textAt] === "\t") textAt++;
		const old = known.exec(line.slice(textAt));
		const rest = line.slice(textAt + (old ? old[0].length : 0));
		let prefix = "";
		if (!remove && level >= start && rest.trim() !== "") {
			const index = level - start;
			if (counters.length > index + 1) counters.length = index + 1;
			while (counters.length < index) counters.push(1);
			counters[index] = (counters[index] ?? 0) + 1;
			const parts = counters.map((n, i) => i === 0 ? first(n) : String(n));
			prefix = parts.join(sep) + (parts.length === 1 ? sep : "") + " ";
			headings++;
		}
		const was = old ? old[0] : "";
		if (prefix !== was) edits.push({ at: at + textAt, remove: was.length, insert: prefix });
	}
	return { edits, off: false, headings };
}

/** Where a place in the note ends up once the edits are made. */
function mapped(edits, place) {
	let shift = 0;
	for (const e of edits) {
		if (place < e.at) break;
		if (place <= e.at + e.remove) return e.at + shift + e.insert.length;
		shift += e.insert.length - e.remove;
	}
	return place + shift;
}

/** Makes the edits in one change and keeps the selection where it was. */
function apply(editor, edits) {
	const { from, to } = editor.selection;
	const text = editor.text;
	const start = edits[0].at;
	const last = edits[edits.length - 1];
	const end = last.at + last.remove;
	let middle = "";
	let at = start;
	for (const e of edits) {
		middle += text.slice(at, e.at) + e.insert;
		at = e.at + e.remove;
	}
	editor.replace(start, end, middle);
	editor.select(mapped(edits, from), mapped(edits, to));
}

function run(editor, remove) {
	const { edits, off, headings } = plan(editor.text, remove);
	if (off) return propo.notice("Numbering is turned off for this note.");
	if (!edits.length) return propo.notice(remove ? "No heading numbers to remove." : headings ? "Headings are already numbered." : "No headings to number.");
	apply(editor, edits);
	propo.notice(remove ? `Removed ${edits.length} heading ${edits.length === 1 ? "number" : "numbers"}.` : `Numbered ${edits.length} ${edits.length === 1 ? "heading" : "headings"}.`);
}

propo.addCommand({ id: "number", name: "Number Headings", run: (editor) => run(editor, false) });
propo.addCommand({ id: "remove", name: "Remove Heading Numbers", run: (editor) => run(editor, true) });

// Keeps the numbers right while a heading is being written. A key that comes after a change is
// where it is noticed, so that key is carried out here once the numbers are made right.
propo.onKey((editor, { key }) => {
	if (!propo.settings.auto || !/^ {0,3}#{1,6}[ \t]/.test(editor.line().text)) return false;
	const typed = [...key].length === 1;
	if (!typed && key !== "Enter" && key !== "Backspace") return false;
	if (editor.code?.block) return false;
	const { edits } = plan(editor.text, false);
	if (!edits.length) return false;
	apply(editor, edits);
	const { from, to } = editor.selection;
	if (typed) editor.insert(key);
	else if (key === "Enter") editor.insert("\n");
	else if (from !== to) editor.insert("");
	else if (from > 0) {
		const pair = /[\uDC00-\uDFFF]/.test(editor.text[from - 1]) && /[\uD800-\uDBFF]/.test(editor.text[from - 2] ?? "");
		editor.replace(from - (pair ? 2 : 1), from, "");
	}
	return true;
});
