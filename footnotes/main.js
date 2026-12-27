"use strict";

// What holds no footnotes: code and formulas in a line.
const IN_LINE = /(`+)(?!`)(?:[^\n]|\n(?!\n))*?\1(?!`)|\$\$[\s\S]*?\$\$|(?<![\\$\d])\$(?!\s)(?:[^$\n\\]|\\.)*?(?<!\s)\$(?!\d)/g;
const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*$/gm;
const PROPERTIES = /^---\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?=\n|$)/;
const DEFINITION = /^ {0,3}\[\^([^\s\]]+)\]:[ \t]*/gm;
const REFERENCE = /\[\^([^\s\]]+)\]/g;
const SKIPPED = /[.,;:!?…)"'”’»*_~=]/;
const WORD = /[\p{L}\p{N}]/u;
const NUMBER = /^\d+$/;

// ---- Reading the note ---------------------------------------------------------------------------

/** The properties, fenced code, and code and formulas in a line, with the text blanked out in them. */
function blocked(text) {
	const ranges = [];
	const props = PROPERTIES.exec(text);
	if (props) ranges.push({ from: 0, to: props[0].length, kind: "properties" });
	let open = null;
	FENCE.lastIndex = 0;
	for (let m; (m = FENCE.exec(text)) !== null;) {
		const mark = m[1];
		if (!open) open = { from: m.index, ch: mark[0], size: mark.length };
		else if (mark[0] === open.ch && mark.length >= open.size && m[0].trim() === mark) {
			ranges.push({ from: open.from, to: m.index + m[0].length, kind: "fence" });
			open = null;
		}
	}
	if (open) ranges.push({ from: open.from, to: text.length, kind: "fence" });
	ranges.sort((a, b) => a.from - b.from);
	// The stretches between those are prose, where a line may still have code or a formula.
	const prose = [];
	let at = 0;
	for (const r of ranges) {
		if (r.from > at) prose.push([at, r.from]);
		at = Math.max(at, r.to);
	}
	prose.push([at, text.length]);
	for (const [from, to] of prose) {
		const piece = text.slice(from, to);
		IN_LINE.lastIndex = 0;
		for (let m; (m = IN_LINE.exec(piece)) !== null;) {
			ranges.push({ from: from + m.index, to: from + m.index + m[0].length, kind: m[0][0] === "`" ? "code" : "math" });
		}
	}
	ranges.sort((a, b) => a.from - b.from);
	let masked = "";
	let last = 0;
	for (const r of ranges) {
		masked += text.slice(last, r.from) + text.slice(r.from, r.to).replace(/[^\n]/g, " ");
		last = r.to;
	}
	return { ranges, masked: masked + text.slice(last) };
}

const lineEnd = (text, at) => { const end = text.indexOf("\n", at); return end < 0 ? text.length : end; };

/** Every footnote in the note: references, definitions with the lines that go on, and inline ones. */
function parse(text) {
	const { ranges, masked } = blocked(text);
	const defs = [];
	DEFINITION.lastIndex = 0;
	for (let m; (m = DEFINITION.exec(masked)) !== null;) {
		const at = m.index;
		let last = lineEnd(text, at);
		// Lines indented under it are part of it, and so are blank lines between those.
		for (let p = last; p < text.length;) {
			const end = lineEnd(text, p + 1);
			const line = text.slice(p + 1, end);
			if (/^[ \t]+\S/.test(line)) last = end;
			else if (line.trim() !== "") break;
			p = end;
		}
		const indent = m[0].indexOf("[");
		defs.push({ label: m[1], at, labelAt: at + indent + 2, start: at + m[0].length, end: last });
	}
	const refs = [];
	REFERENCE.lastIndex = 0;
	for (let m; (m = REFERENCE.exec(masked)) !== null;) {
		const before = masked.slice(masked.lastIndexOf("\n", m.index - 1) + 1, m.index);
		const end = m.index + m[0].length;
		if (masked[end] === ":" && /^ {0,3}$/.test(before)) continue;
		refs.push({ label: m[1], at: m.index, end, labelAt: m.index + 2 });
	}
	const inline = [];
	for (let i = masked.indexOf("^["); i >= 0; i = masked.indexOf("^[", i + 1)) {
		if (masked[i - 1] === "\\") continue;
		let depth = 1;
		let j = i + 2;
		for (; j < masked.length && depth > 0; j++) {
			const c = masked[j];
			if (c === "\\") j++;
			else if (c === "[") depth++;
			else if (c === "]") depth--;
			else if (c === "\n" && masked[j + 1] === "\n") break;
		}
		if (depth === 0) inline.push({ at: i, end: j, text: text.slice(i + 2, j - 1) });
	}
	return { text, ranges, defs, refs, inline };
}

/** The first number no footnote has. */
function nextNumber(parsed) {
	let top = 0;
	for (const { label } of [...parsed.refs, ...parsed.defs]) if (NUMBER.test(label)) top = Math.max(top, Number(label));
	return top + 1;
}

/** Where a new definition goes: after the definitions at the bottom, or else at the end of the text. */
function bottom(parsed) {
	const { text, defs } = parsed;
	const at = text.trimEnd().length;
	const last = defs[defs.length - 1];
	if (!last || last.end !== at) return { at, gap: "\n\n" };
	const before = defs[defs.length - 2];
	return { at, gap: before && /\n[ \t]*\n/.test(text.slice(before.end, last.at)) ? "\n\n" : "\n" };
}

// ---- Making changes -----------------------------------------------------------------------------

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

/** Makes the edits, which are in order and apart, as one change, and keeps the selection where it was. */
function apply(editor, edits) {
	if (!edits.length) return;
	const { from, to } = editor.selection;
	const text = editor.text;
	const start = edits[0].at;
	const last = edits[edits.length - 1];
	let middle = "";
	let at = start;
	for (const e of edits) {
		middle += text.slice(at, e.at) + e.insert;
		at = e.at + e.remove;
	}
	editor.replace(start, last.at + last.remove, middle);
	editor.select(mapped(edits, from), mapped(edits, to));
}

/** Makes the text what `next` is by changing only what differs. */
function commit(editor, next) {
	const old = editor.text;
	if (old === next) return;
	const most = Math.min(old.length, next.length);
	let from = 0;
	while (from < most && old[from] === next[from]) from++;
	if (from > 0 && /[\uD800-\uDBFF]/.test(old[from - 1])) from--;
	let past = 0;
	while (past < most - from && old[old.length - 1 - past] === next[next.length - 1 - past]) past++;
	if (past > 0 && /[\uDC00-\uDFFF]/.test(old[old.length - past])) past--;
	const { from: a, to: b } = editor.selection;
	const move = (x) => x <= from ? x : x >= old.length - past ? x + next.length - old.length : from;
	editor.replace(from, old.length - past, next.slice(from, next.length - past));
	editor.select(move(a), move(b));
}

/** The text from `from` to `to` with the edits inside it made. */
function rewrite(text, from, to, edits) {
	let out = "";
	let at = from;
	for (const e of edits) {
		if (e.at < from || e.at + e.remove > to) continue;
		out += text.slice(at, e.at) + e.insert;
		at = e.at + e.remove;
	}
	return out + text.slice(at, to);
}

/** The edits that number the footnotes in the order they are first pointed at. */
function renumbering(parsed) {
	const { text, refs, defs } = parsed;
	const labels = new Map();
	let n = 0;
	const name = (label) => {
		if (!labels.has(label)) labels.set(label, NUMBER.test(label) ? String(++n) : label);
	};
	refs.forEach((r) => name(r.label));
	const pointed = labels.size;
	defs.forEach((d) => name(d.label));
	const edits = [];
	for (const item of [...refs, ...defs]) {
		const label = labels.get(item.label);
		if (label !== item.label) edits.push({ at: item.labelAt, remove: item.label.length, insert: label });
	}
	edits.sort((a, b) => a.at - b.at);
	// Definitions that are all at the bottom are put in the order of their numbers.
	const apart = defs.some((d, i) => i > 0 && text.slice(defs[i - 1].end, d.at).trim() !== "");
	if (defs.length > 1 && !apart && text.slice(defs[defs.length - 1].end).trim() === "") {
		const place = new Map([...labels.keys()].map((label, index) => [label, index]));
		const rank = (d, i) => {
			const index = place.get(d.label);
			return (index < pointed ? index : pointed) * 1e6 + i;
		};
		const order = defs.map((d, i) => ({ d, key: rank(d, i) })).sort((a, b) => a.key - b.key).map((x) => x.d);
		if (order.some((d, i) => d !== defs[i])) {
			const gap = /\n[ \t]*\n/.test(text.slice(defs[0].end, defs[1].at)) ? "\n\n" : "\n";
			const block = order.map((d) => rewrite(text, d.at, d.end, edits)).join(gap);
			const from = defs[0].at;
			const to = defs[defs.length - 1].end;
			return [...edits.filter((e) => e.at < from || e.at >= to), { at: from, remove: to - from, insert: block }].sort((a, b) => a.at - b.at);
		}
	}
	return edits;
}

/** The text without the definitions `drop` says to, and the blank lines that are left over. */
function withoutDefinitions(parsed, drop) {
	const { text, defs } = parsed;
	const lines = text.split("\n");
	const newline = text.endsWith("\n");
	if (newline) lines.pop();
	const starts = [];
	let at = 0;
	for (const line of lines) {
		starts.push(at);
		at += line.length + 1;
	}
	const lineAt = (offset) => {
		let low = 0, high = starts.length - 1;
		while (low < high) {
			const mid = (low + high + 1) >> 1;
			if (starts[mid] <= offset) low = mid;
			else high = mid - 1;
		}
		return low;
	};
	const gone = new Array(lines.length).fill(false);
	let count = 0;
	for (const d of defs) {
		if (!drop(d)) continue;
		count++;
		for (let i = lineAt(d.at); i <= lineAt(d.end); i++) gone[i] = true;
	}
	let lastContent = -1;
	lines.forEach((line, i) => { if (!gone[i] && line.trim() !== "") lastContent = i; });
	const out = [];
	for (let i = 0; i < lines.length;) {
		if (!gone[i]) {
			out.push(lines[i++]);
			continue;
		}
		let j = i;
		while (j < lines.length && gone[j]) j++;
		if (j > lastContent) {
			while (out.length && out[out.length - 1].trim() === "") out.pop();
			break;
		}
		const blank = (k) => lines[k].trim() === "";
		// A gap that was between blank lines is not left twice.
		if ((!out.length || out[out.length - 1].trim() === "") && blank(j)) {
			while (j < lines.length && blank(j) && !gone[j]) j++;
		}
		i = j;
	}
	return { text: out.join("\n") + (newline && out.length ? "\n" : ""), count };
}

// ---- Commands -----------------------------------------------------------------------------------

/** Where a footnote written at `at` goes: after the word and the punctuation that follows it. */
function spot(parsed, at) {
	const { text } = parsed;
	const inside = parsed.ranges.find((r) => r.from < at && at < r.to);
	let moved = false;
	if (inside) {
		at = inside.to;
		moved = true;
	} else if (WORD.test(text[at - 1] ?? "")) {
		while (at < text.length && WORD.test(text[at])) at++;
		moved = true;
	}
	if (moved) while (at < text.length && SKIPPED.test(text[at])) at++;
	return at;
}

function insertFootnote(editor) {
	const parsed = parse(editor.text);
	const at = editor.selection.to;
	const barred = parsed.ranges.find((r) => r.from < at && at < r.to && (r.kind === "properties" || r.kind === "fence"));
	if (barred) return propo.notice("A footnote can not go in code or properties.");
	const def = parsed.defs.find((d) => d.at <= at && at <= d.end);
	if (def) {
		const ref = parsed.refs.find((r) => r.label === def.label);
		if (!ref) return propo.notice("Nothing points to this footnote.");
		return editor.select(ref.end);
	}
	const ref = parsed.refs.find((r) => r.at <= at && at <= r.end);
	if (ref) {
		const found = parsed.defs.find((d) => d.label === ref.label);
		if (found) return editor.select(found.end);
		return write(editor, parsed, ref.label, null);
	}
	const label = String(nextNumber(parsed));
	write(editor, parsed, label, spot(parsed, at));
}

/** Writes a definition at the bottom with the caret in it, and the reference at `place` unless that is null. */
function write(editor, parsed, label, place) {
	const { at, gap } = bottom(parsed);
	const def = `${gap}[^${label}]: `;
	if (place === null) {
		editor.replace(at, at, def);
		return editor.select(at + def.length);
	}
	const ref = `[^${label}]`;
	place = Math.min(place, at);
	if (place === at) {
		editor.replace(at, at, ref + def);
		return editor.select(at + ref.length + def.length);
	}
	editor.replace(at, at, def);
	editor.replace(place, place, ref);
	editor.select(at + ref.length + def.length);
}

function insertInline(editor) {
	const parsed = parse(editor.text);
	const at = editor.selection.to;
	if (parsed.ranges.some((r) => r.from < at && at < r.to && (r.kind === "properties" || r.kind === "fence"))) {
		return propo.notice("A footnote can not go in code or properties.");
	}
	const place = spot(parsed, at);
	editor.replace(place, place, "^[]");
	editor.select(place + 2);
}

function renumber(editor) {
	const edits = renumbering(parse(editor.text));
	if (!edits.length) return propo.notice("Footnotes are in order.");
	apply(editor, edits);
}

function removeUnused(editor) {
	const parsed = parse(editor.text);
	const used = new Set(parsed.refs.map((r) => r.label));
	const { text, count } = withoutDefinitions(parsed, (d) => !used.has(d.label));
	if (!count) return propo.notice("No unused footnotes.");
	commit(editor, text);
	propo.notice(`Removed ${count} unused ${count === 1 ? "footnote" : "footnotes"}.`);
}

function toNumbered(editor) {
	const parsed = parse(editor.text);
	if (!parsed.inline.length) return propo.notice("No inline footnotes.");
	const first = nextNumber(parsed);
	const edits = parsed.inline.map((f, i) => ({ at: f.at, remove: f.end - f.at, insert: `[^${first + i}]` }));
	const { at, gap } = bottom(parsed);
	const defs = parsed.inline.map((f, i) => `[^${first + i}]: ${f.text.replace(/\s*\n\s*/g, " ").trim()}`);
	edits.push({ at, remove: 0, insert: gap + defs.join("\n") });
	edits.sort((a, b) => a.at - b.at);
	apply(editor, edits);
	apply(editor, renumbering(parse(editor.text)));
}

/** Whether a definition's text can sit in a footnote in a line: one paragraph, with its brackets paired. */
function fits(text) {
	let depth = 0;
	for (const c of text) {
		if (c === "[") depth++;
		else if (c === "]" && --depth < 0) return false;
	}
	return depth === 0 && text.trim() !== "" && !/\n[ \t]*\n/.test(text);
}

function toInline(editor) {
	const parsed = parse(editor.text);
	const text = new Map();
	for (const d of parsed.defs) {
		const body = editor.text.slice(d.start, d.end);
		if (!text.has(d.label) && fits(body)) text.set(d.label, body.split("\n").map((l) => l.trim()).join(" ").trim());
	}
	const edits = parsed.refs.filter((r) => text.has(r.label)).map((r) => ({ at: r.at, remove: r.end - r.at, insert: `^[${text.get(r.label)}]` }));
	if (!edits.length) return propo.notice("No numbered footnotes to turn into inline ones.");
	const converted = new Set(edits.map((e) => editor.text.slice(e.at + 2, e.at + e.remove - 1)));
	apply(editor, edits);
	const after = parse(editor.text);
	commit(editor, withoutDefinitions(after, (d) => converted.has(d.label)).text);
}

propo.addCommand({ id: "footnote", name: "Insert or Jump to Footnote", key: "mod+shift+6", run: insertFootnote });
propo.addCommand({ id: "inline", name: "Insert Inline Footnote", run: insertInline });
propo.addCommand({ id: "renumber", name: "Renumber Footnotes", run: renumber });
propo.addCommand({ id: "remove-unused", name: "Remove Unused Footnotes", run: removeUnused });
propo.addCommand({ id: "to-numbered", name: "Turn Inline Footnotes into Numbered", run: toNumbered });
propo.addCommand({ id: "to-inline", name: "Turn Numbered Footnotes into Inline", run: toInline });
