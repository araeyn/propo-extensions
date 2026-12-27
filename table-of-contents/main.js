"use strict";

const OPEN = "<!-- toc -->";
const CLOSE = "<!-- /toc -->";
const LINES = /^[ \t]*(?:#{1,6}(?=[ \t]|$)|`{3,}|~{3,}|\$\$|<!--\s*\/?toc\s*-->[ \t]*$)/gim;

/** Where the properties at the top of the note end, or 0. */
function propertiesEnd(text) {
	if (!text.startsWith("---\n")) return 0;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text.slice(3));
	return close ? 3 + close.index + close[0].length : 0;
}

/** How a heading is written in a link to it: Propo finds it by its words, so marks that are not words go. */
function linkText(title) {
	return title
		.replace(/\s+#+\s*$/, "")
		.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(?<![\p{L}\p{N}])_+([^_]+?)_+(?![\p{L}\p{N}])/gu, "$1")
		.replace(/[*`~=\[\]|#^\\]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The headings outside of code, and the comments that mark the list. */
function scan(text) {
	const headings = [];
	const marks = [];
	let fence = null;
	let math = false;
	LINES.lastIndex = propertiesEnd(text);
	for (let m; (m = LINES.exec(text)) !== null;) {
		const stop = text.indexOf("\n", m.index);
		const line = text.slice(m.index, stop < 0 ? text.length : stop);
		const mark = m[0].trimStart();
		if (mark[0] === "`" || mark[0] === "~") {
			if (!fence) fence = { ch: mark[0], size: mark.length };
			else if (mark[0] === fence.ch && mark.length >= fence.size && line.trim() === mark) fence = null;
			continue;
		}
		if (fence) continue;
		if (mark === "$$") {
			if (line.split("$$").length % 2 === 0) math = !math;
			continue;
		}
		if (math) continue;
		if (mark[0] === "<") {
			marks.push({ open: !mark.includes("/"), from: m.index, to: m.index + line.length });
			continue;
		}
		if (line.length - line.trimStart().length > 3) continue;
		const rest = line.slice(line.indexOf("#") + mark.length).trim();
		const title = linkText(rest);
		if (title) headings.push({ level: mark.length, title });
	}
	return { headings, marks, fenced: fence !== null };
}

/** The lines of the list. */
function list(headings) {
	const from = Math.min(Number(propo.settings.from) || 1, Number(propo.settings.to) || 6);
	const to = Math.max(Number(propo.settings.from) || 1, Number(propo.settings.to) || 6);
	const numbers = propo.settings.style === "Numbers";
	const stack = [];
	const counts = [];
	const lines = [];
	for (const { level, title } of headings) {
		if (level < from || level > to) continue;
		while (stack.length && stack[stack.length - 1] >= level) stack.pop();
		const depth = stack.length;
		stack.push(level);
		counts.length = depth + 1;
		counts[depth] = (counts[depth] ?? 0) + 1;
		lines.push("\t".repeat(depth) + (numbers ? `${counts[depth]}.` : "-") + ` [[#${title}]]`);
	}
	return lines;
}

/** What goes between the two comments. */
function body(headings) {
	const title = (propo.settings.title ?? "").trim();
	const lines = list(headings);
	return [...(title && lines.length ? [`**${title}**`, ""] : []), ...lines].join("\n");
}

/** Makes the text what `next` is by changing only what differs, with the caret where it was. */
function commit(editor, next) {
	const old = editor.text;
	const most = Math.min(old.length, next.length);
	let from = 0;
	while (from < most && old[from] === next[from]) from++;
	if (from > 0 && /[\uD800-\uDBFF]/.test(old[from - 1])) from--;
	let past = 0;
	while (past < most - from && old[old.length - 1 - past] === next[next.length - 1 - past]) past++;
	if (past > 0 && /[\uDC00-\uDFFF]/.test(old[old.length - past])) past--;
	const { from: a, to: b } = editor.selection;
	const end = next.length - past;
	const move = (x) => x <= from ? x : x >= old.length - past ? x + next.length - old.length : end;
	editor.replace(from, old.length - past, next.slice(from, next.length - past));
	editor.select(move(a), move(b));
}

/** The first pair of comments, as where the text between them is. */
function block(marks) {
	let open = null;
	for (const m of marks) {
		if (m.open) open = m;
		else if (open) return { from: open.to, to: m.from };
	}
	return null;
}

function refresh(editor, found, headings) {
	const text = editor.text;
	const inner = body(headings);
	const next = text.slice(0, found.from) + "\n" + (inner ? inner + "\n" : "") + text.slice(found.to);
	if (next === text) return propo.notice("The table of contents is up to date.");
	commit(editor, next);
}

function update(editor) {
	const { headings, marks } = scan(editor.text);
	const found = block(marks);
	if (!found) return propo.notice("There is no table of contents. Insert one first.");
	refresh(editor, found, headings);
}

function insert(editor) {
	const text = editor.text;
	const { headings, marks } = scan(text);
	const found = block(marks);
	if (found) return refresh(editor, found, headings);
	const { from, to } = editor.selection;
	if (editor.code?.block || (text.startsWith("---\n") && from < propertiesEnd(text))) {
		return propo.notice("A table of contents can not go in code or properties.");
	}
	if (!list(headings).length) return propo.notice("No headings to list.");
	const before = from > 0 && text[from - 1] !== "\n" ? "\n" : "";
	const after = to < text.length && text[to] !== "\n" ? "\n" : "";
	const written = `${before}${OPEN}\n${body(headings)}\n${CLOSE}${after}`;
	editor.replace(from, to, written);
	editor.select(from + written.length - after.length);
}

propo.addCommand({ id: "insert", name: "Insert Table of Contents", run: insert });
propo.addCommand({ id: "update", name: "Update Table of Contents", run: update });
