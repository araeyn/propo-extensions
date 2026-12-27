// Callouts are quotes that start with [!type]. Each type has a color, and a callout's lines get a
// faint ground of it. ==Highlighted words== get the theme's own highlighter color.

const COLORS = {
	blue: ["1b6ef3", "6aa7ff"],
	cyan: ["0d96ac", "5cd3e3"],
	green: ["1a9b52", "59d98e"],
	orange: ["d9730d", "ffa24d"],
	red: ["d1383d", "ff7b7b"],
	purple: ["8a4fd6", "c19bff"],
	gray: ["6b7280", "a0a7b4"],
};

// Each type and the names it goes by.
const TYPES = {
	note: ["blue", []],
	abstract: ["cyan", ["summary", "tldr"]],
	info: ["blue", []],
	todo: ["blue", []],
	tip: ["cyan", ["hint", "important"]],
	success: ["green", ["check", "done"]],
	question: ["orange", ["help", "faq"]],
	warning: ["orange", ["caution", "attention"]],
	failure: ["red", ["fail", "missing"]],
	danger: ["red", ["error"]],
	bug: ["red", []],
	example: ["purple", []],
	quote: ["gray", ["cite"]],
};

const COLOR_OF = {};
for (const [type, [color, names]] of Object.entries(TYPES)) {
	COLOR_OF[type] = color;
	for (const name of names) COLOR_OF[name] = color;
}

const HEADER = /^((?:[ \t]*>)+)[ \t]?\[!([\w-]+)\]([+-]?)/;
const QUOTE = /^(?:[ \t]*>)+/;
const MARK = /(?<![=\\])==(?!=)(?=[^\s=])[^\n]*?(?<=[^\s=])==(?!=)/g;
const SKIP = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\$[^$\n]+\$|\\./g;
const WORD = /[\p{L}\p{N}\p{M}'\u2019_]/u;
const PREFIX = /^(?:[ \t]*>)*[ \t]*(?:#{1,6}[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?)?/;

const tint = (color, alpha) => `light-dark(#${COLORS[color][0]}${alpha}, #${COLORS[color][1]}${alpha})`;
const strong = (color) => `light-dark(#${COLORS[color][0]}, #${COLORS[color][1]})`;

// ---- Looks ---------------------------------------------------------------------------------

function marksIn(line) {
	if (!line.includes("==")) return [];
	const flat = line.replace(SKIP, (m) => "\u0000".repeat(m.length));
	return [...flat.matchAll(MARK)].map((m) => [m.index, m.index + m[0].length]);
}

/** Paints [from, to) with `base`, and the highlighted words in it with the highlighter color. */
function paint(out, from, to, base, marks, highlights) {
	let at = from;
	if (highlights) {
		for (const [a, b] of marks) {
			if (base && from + a > at) out.push({ from: at, to: from + a, ...base });
			out.push({ from: from + a, to: from + b, background: "mark" });
			at = from + b;
		}
	}
	if (base && to > at) out.push({ from: at, to, ...base });
}

/** Where the note's properties end, or 0. */
function propertiesEnd(text) {
	if (!text.startsWith("---\n")) return 0;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/g;
	close.lastIndex = 3;
	const found = close.exec(text);
	return found ? found.index + found[0].length : 0;
}

propo.highlight((editor) => {
	const { highlights, callouts } = propo.settings;
	const text = editor.text;
	const colored = callouts && text.includes("[!");
	if (!colored && !(highlights && text.includes("=="))) return [];
	const out = [];
	let stack = [];
	let before = 0;
	let fence = null;
	let end = 0;
	for (let at = propertiesEnd(text); at <= text.length; at = end + 1) {
		end = text.indexOf("\n", at);
		if (end < 0) end = text.length;
		const line = text.slice(at, end);
		if (fence) {
			if (new RegExp(`^[ \\t]*${fence.ch}{${fence.len},}[ \\t]*$`).test(line)) fence = null;
			continue;
		}
		const quote = QUOTE.exec(line);
		if (!quote) {
			stack = [];
			before = 0;
			const f = line.includes("```") || line.includes("~~~") ? /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line) : null;
			if (f && !(f[1][0] === "`" && f[2].includes("`"))) fence = { ch: f[1][0], len: f[1].length };
			else if (highlights && line.includes("==")) paint(out, at, end, null, marksIn(line), true);
			continue;
		}
		const depth = quote[0].split(">").length - 1;
		while (stack.length && stack[stack.length - 1].depth > depth) stack.pop();
		const head = colored && depth > before ? HEADER.exec(line) : null;
		if (head && head[1].split(">").length - 1 === depth) stack.push({ depth, color: COLOR_OF[head[2].toLowerCase()] ?? "blue" });
		else if (colored && depth > before) stack.push({ depth, color: stack.length ? stack[stack.length - 1].color : null });
		before = depth;
		const mine = colored ? [...stack].reverse().find((s) => s.color) : null;
		const base = !mine ? null : head
			? { background: tint(mine.color, "26"), color: strong(mine.color) }
			: { background: tint(mine.color, "14") };
		paint(out, at, end, base, marksIn(line), highlights);
	}
	return out;
});

// ---- Commands ------------------------------------------------------------------------------

function lineStart(text, at) {
	return at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
}

function lineEnd(text, at) {
	const end = text.indexOf("\n", at);
	return end < 0 ? text.length : end;
}

/** Replaces only what differs inside [from, to]. */
function put(editor, from, to, next) {
	const old = editor.text.slice(from, to);
	if (next === old) return;
	const max = Math.min(old.length, next.length);
	let a = 0;
	while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
	let b = 0;
	while (b < max - a && old.charCodeAt(old.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
	if (a > 0 && /[\ud800-\udbff]/.test(old[a - 1])) a--;
	if (b > 0 && /[\udc00-\udfff]/.test(old[old.length - b])) b--;
	editor.replace(from + a, to - b, next.slice(a, next.length - b));
}

const WRAPPED = /^==(?!=)(.+?)==$/;

function wrapWord(editor) {
	const text = editor.text;
	const line = editor.line();
	const at = editor.caret;
	let from = at;
	let to = at;
	while (from > line.from && WORD.test(text[from - 1])) from--;
	while (to < line.to && WORD.test(text[to])) to++;
	return from === to ? null : { from, to };
}

/** Highlights the words on one line, or takes the highlighting off if they have it. */
function toggleSpan(editor, from, to) {
	const text = editor.text;
	const chosen = text.slice(from, to);
	const inner = WRAPPED.exec(chosen);
	if (inner) {
		editor.replace(from, to, inner[1]);
		editor.select(from, from + inner[1].length);
	} else if (text.slice(from - 2, from) === "==" && text.slice(to, to + 2) === "==") {
		editor.replace(to, to + 2, "");
		editor.replace(from - 2, from, "");
		editor.select(from - 2, to - 2);
	} else {
		editor.replace(to, to, "==");
		editor.replace(from, from, "==");
		editor.select(from + 2, to + 2);
	}
}

propo.addCommand({
	id: "highlight", name: "Highlight Selection",
	run(editor) {
		const text = editor.text;
		const { from, to } = editor.selection;
		if (from !== to && !text.slice(from, to).includes("\n")) return toggleSpan(editor, from, to);
		if (from === to) {
			const word = wrapWord(editor);
			if (word) return toggleSpan(editor, word.from, word.to);
			editor.insert("====");
			editor.select(from + 2);
			return;
		}
		const first = lineStart(text, from);
		const parts = text.slice(from, to).split("\n").map((part, i) => {
			const prefix = i > 0 || from === first ? PREFIX.exec(part)[0] : "";
			const body = part.slice(prefix.length);
			const content = body.replace(/[ \t]+$/, "");
			return { prefix, content, tail: body.slice(content.length) };
		});
		const filled = parts.filter((p) => p.content !== "");
		const all = filled.length > 0 && filled.every((p) => WRAPPED.test(p.content));
		const next = parts.map((p) => {
			if (p.content === "") return p.prefix + p.content + p.tail;
			const word = all ? WRAPPED.exec(p.content)[1] : `==${p.content}==`;
			return p.prefix + word + p.tail;
		}).join("\n");
		put(editor, from, to, next);
		editor.select(from, from + next.length);
	},
});

/** The first line of the quote block that holds `at`, if it is a callout. */
function calloutAt(text, at) {
	let start = lineStart(text, at);
	if (!QUOTE.test(text.slice(start, lineEnd(text, start)))) return null;
	while (start > 0) {
		const before = lineStart(text, start - 1);
		if (!QUOTE.test(text.slice(before, start - 1))) break;
		start = before;
	}
	const head = HEADER.exec(text.slice(start, lineEnd(text, start)));
	return head && head[1].split(">").length === 2 ? { start, head } : null;
}

function blockEnd(text, start) {
	let end = lineEnd(text, start);
	while (end < text.length) {
		const next = lineEnd(text, end + 1);
		if (!QUOTE.test(text.slice(end + 1, next))) break;
		end = next;
	}
	return end;
}

function writeCallout(editor, type) {
	const text = editor.text;
	const { from, to } = editor.selection;
	const found = calloutAt(text, from);
	if (found) {
		const { start, head } = found;
		const typeAt = start + head[0].length - head[3].length - 1 - head[2].length;
		return put(editor, typeAt, typeAt + head[2].length, type);
	}
	const first = lineStart(text, from);
	const last = from !== to && text[to - 1] === "\n" ? to - 1 : lineEnd(text, to);
	const lines = text.slice(first, last).split("\n");
	if (lines.every((l) => l.trim() === "")) {
		const template = `> [!${type}]\n> `;
		editor.replace(first, last, template);
		editor.select(first + template.length);
		return;
	}
	const indent = /^[ \t]*/.exec(lines.find((l) => l.trim() !== ""))[0];
	const body = lines.map((l) => (l.trim() === "" ? `${indent}>` : `${indent}> ${l.startsWith(indent) ? l.slice(indent.length) : l.trimStart()}`));
	const next = [`${indent}> [!${type}]`, ...body].join("\n");
	put(editor, first, last, next);
	editor.select(from === to ? first + next.length : first, first + next.length);
}

for (const type of Object.keys(TYPES)) {
	propo.addCommand({ id: `callout-${type}`, name: `${type[0].toUpperCase()}${type.slice(1)} Callout`, run: (editor) => writeCallout(editor, type) });
}

propo.addCommand({
	id: "remove-callout", name: "Remove Callout",
	run(editor) {
		const text = editor.text;
		const found = calloutAt(text, editor.selection.from);
		if (!found) return propo.notice("Put the caret in a callout first.");
		const { start, head } = found;
		const end = blockEnd(text, start);
		const lines = text.slice(start, end).split("\n");
		const title = lines[0].slice(head[0].length).trim();
		const rest = lines.slice(1).map((l) => l.replace(/^([ \t]*)>[ \t]?/, "$1"));
		put(editor, start, end, (title ? [title, ...rest] : rest).join("\n"));
		editor.select(Math.min(start, editor.text.length));
	},
});
