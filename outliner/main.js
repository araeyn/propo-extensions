"use strict";

// A list item is the line with its marker and everything indented deeper below it.
const ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))(?:([ \t]+)|$)(?:(\[[ xX]\])(?:([ \t]+)|$))?/;
const QUOTE = /^(?:[ \t]{0,3}>[ \t]?)*/;
const FENCE = /^(`{3,}|~{3,})/;
const BREAK = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

function width(indent) {
	let total = 0;
	for (const ch of indent) total += ch === "\t" ? 4 : 1;
	return total;
}

/** What a line is: an item (with where its text starts), other text, or blank. */
function read(text) {
	const q = QUOTE.exec(text)[0];
	const rest = text.slice(q.length);
	const depth = q.split(">").length - 1;
	const m = BREAK.test(rest) ? null : ITEM.exec(rest);
	if (!m) {
		const indent = /^[ \t]*/.exec(rest)[0];
		return { item: false, q, depth, indent, w: width(indent), blank: indent.length === rest.length };
	}
	const numbered = m[3] !== undefined;
	return {
		item: true, q, depth, indent: m[1], w: width(m[1]), blank: false,
		numbered, num: numbered ? Number(m[3]) : 0, delim: m[4] ?? "", bullet: m[2] ?? "",
		gap: m[5] ?? "", box: m[6] === undefined ? "" : m[6] + (m[7] ?? ""),
		start: q.length + m[0].length, body: rest.slice(m[0].length),
	};
}

/** `read` for each line, which are also told whether they are in a fenced code block. */
function scan(lines) {
	let fence = null;
	return lines.map(({ t }) => {
		const x = read(t);
		const open = t.includes("`") || t.includes("~") ? FENCE.exec(t.slice(x.q.length).trimStart()) : null;
		if (fence) {
			const closes = open && open[1][0] === fence[0] && open[1].length >= fence.length && t.slice(x.q.length).trim() === open[1];
			if (closes) fence = null;
			return { item: false, depth: x.depth, w: x.w, q: x.q, indent: x.indent, blank: x.blank, code: true, fence: closes ? "close" : "in" };
		}
		if (open && !x.item) {
			fence = open[1];
			return { item: false, depth: x.depth, w: x.w, q: x.q, indent: x.indent, blank: false, code: true, fence: "open" };
		}
		x.code = false;
		return x;
	});
}

// ---- Finding the list ---------------------------------------------------------------------------

const lineStart = (text, at) => at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
const lineEnd = (text, at) => { const end = text.indexOf("\n", at); return end < 0 ? text.length : end; };

/** The lines around `at` that go on in one list, with any blank lines between them. */
function span(text, at) {
	let from = lineStart(text, at);
	let to = lineEnd(text, at);
	const depth = read(text.slice(from, to)).depth;
	for (let start = from; start > 0;) {
		const prev = lineStart(text, start - 1);
		const x = read(text.slice(prev, start - 1));
		if (x.depth !== depth) break;
		if (!x.blank) {
			if (!x.item && x.w === 0) break;
			from = prev;
		}
		start = prev;
	}
	for (let end = to; end < text.length;) {
		const next = lineEnd(text, end + 1);
		const x = read(text.slice(end + 1, next));
		if (x.depth !== depth) break;
		if (!x.blank) {
			if (!x.item && x.w === 0) break;
			to = next;
		}
		end = next;
	}
	return { from, to };
}

/** The last line under the item at `i`, counting its own. */
function subtree(infos, i) {
	const w = infos[i].w;
	let last = i;
	let inside = false;
	for (let j = i + 1; j < infos.length; j++) {
		const x = infos[j];
		if (inside || (x.code && x.fence === "open" && x.w > w)) {
			last = j;
			inside = x.fence !== "close";
		} else if (!x.blank) {
			if (x.w <= w) break;
			last = j;
		}
	}
	return last;
}

function parentOf(infos, i) {
	for (let j = i - 1; j >= 0; j--) if (infos[j].item && infos[j].w < infos[i].w) return j;
	return -1;
}

function previousSibling(infos, i) {
	for (let j = i - 1; j >= 0; j--) {
		const x = infos[j];
		if (!x.item || x.w > infos[i].w) continue;
		return x.w === infos[i].w ? j : -1;
	}
	return -1;
}

function nextSibling(infos, i) {
	for (let j = subtree(infos, i) + 1; j < infos.length; j++) {
		if (infos[j].blank) continue;
		return infos[j].item && infos[j].w === infos[i].w ? j : -1;
	}
	return -1;
}

/** The item a line belongs to: itself, or the item whose text it goes on. */
function ownerOf(infos, i) {
	if (infos[i].item) return i;
	for (let j = i - 1; j >= 0; j--) if (infos[j].item && infos[j].w < infos[i].w) return j;
	return -1;
}

/** What one level of indentation is in this list: what its items already use, else a tab. */
function unitOf(infos) {
	let spaces = 0;
	for (const x of infos) {
		if (!x.item || !x.indent) continue;
		if (x.indent[0] === "\t") return "\t";
		if (!spaces || x.indent.length < spaces) spaces = x.indent.length;
	}
	return spaces ? " ".repeat(spaces) : "\t";
}

// ---- The list as lines that can be changed ------------------------------------------------------

class Doc {
	constructor(editor, base, text, from, to) {
		this.editor = editor;
		this.base = base;
		this.old = text;
		this.lines = text.split("\n").map((t) => ({ t }));
		this.a = this.pointAt(from - base);
		this.b = this.pointAt(to - base);
	}
	pointAt(offset) {
		let at = 0;
		for (const l of this.lines) {
			if (offset <= at + l.t.length) return { l, c: offset - at };
			at += l.t.length + 1;
		}
		const l = this.lines[this.lines.length - 1];
		return { l, c: l.t.length };
	}
	scan() { return scan(this.lines); }
	indexOf(l) { return this.lines.indexOf(l); }
	/** Changes a line, and the selection with it. */
	edit(l, at, remove, insert) {
		l.t = l.t.slice(0, at) + insert + l.t.slice(at + remove);
		for (const p of [this.a, this.b]) {
			if (p.l !== l) continue;
			if (p.c >= at + remove) p.c += insert.length - remove;
			else if (p.c > at) p.c = at + insert.length;
		}
	}
	/** Moves the lines from `a` to `b` so they begin at `to` among the lines that stay. */
	relocate(a, b, to) {
		const block = this.lines.splice(a, b - a + 1);
		this.lines.splice(to, 0, ...block);
	}
	commit() {
		const { editor, base, old } = this;
		const text = this.lines.map((l) => l.t).join("\n");
		let from = 0;
		const most = Math.min(old.length, text.length);
		while (from < most && old[from] === text[from]) from++;
		if (from > 0 && /[\uD800-\uDBFF]/.test(old[from - 1])) from--;
		let past = 0;
		while (past < most - from && old[old.length - 1 - past] === text[text.length - 1 - past]) past++;
		if (past > 0 && /[\uDC00-\uDFFF]/.test(old[old.length - past])) past--;
		if (old !== text) editor.replace(base + from, base + old.length - past, text.slice(from, text.length - past));
		let at = base;
		const found = [];
		for (const l of this.lines) {
			for (const p of [this.a, this.b]) if (p.l === l) found.push([p, at + p.c]);
			at += l.t.length + 1;
		}
		const place = (p) => found.find(([q]) => q === p)[1];
		editor.select(place(this.a), place(this.b));
	}
}

/** Whether `at` is in the properties at the top of the note. */
function inProperties(text, at) {
	if (!text.startsWith("---\n")) return false;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text.slice(3));
	return close !== null && at <= 3 + close.index + 1;
}

/** The list the selection is in, or null when it is not in one (or is in code or a formula). */
function open(editor, from, to, strict) {
	const text = editor.text;
	const here = read(text.slice(lineStart(text, from), lineEnd(text, from)));
	if (here.blank || (!here.item && (strict || here.w === 0))) return null;
	if (inProperties(text, from) || editor.math) return null;
	const code = editor.code;
	if (code && code.block) return null;
	const found = span(text, from);
	if (to > found.to) return null;
	const lines = text.slice(found.from, found.to).split("\n");
	let base = found.from;
	let drop = 0;
	while (drop < lines.length && !read(lines[drop]).item) base += lines[drop++].length + 1;
	if (from < base) return null;
	return new Doc(editor, base, text.slice(base, found.to), from, to);
}

// ---- Changes ------------------------------------------------------------------------------------

/** Takes one level of indentation off a line. */
function dedent(doc, l, unit) {
	const x = read(l.t);
	if (x.blank || !x.indent) return;
	let n = x.indent.startsWith(unit) ? unit.length : x.indent[0] === "\t" ? 1 : Math.min(x.indent.length, unit === "\t" ? 4 : unit.length);
	doc.edit(l, x.q.length, n, "");
}

function shift(doc, infos, first, last, out) {
	const unit = unitOf(infos);
	for (let i = first; i <= last; i++) {
		const l = doc.lines[i];
		if (infos[i].blank) continue;
		if (out) dedent(doc, l, unit);
		else doc.edit(l, infos[i].q.length, 0, unit);
	}
}

/** Gives the lines the indentation of `from` in place of what `old` has. */
function reindent(doc, first, last, old, indent) {
	for (let i = first; i <= last; i++) {
		const l = doc.lines[i];
		const x = read(l.t);
		if (!x.blank && l.t.slice(x.q.length).startsWith(old)) doc.edit(l, x.q.length, old.length, indent);
	}
}

/** Whether a numbered item is among the lines that differ from before; only then can numbers need a change. */
function numbersChanged(doc) {
	const before = doc.old.split("\n");
	const after = doc.lines.map((l) => l.t);
	let start = 0;
	while (start < before.length && start < after.length && before[start] === after[start]) start++;
	let end = 0;
	while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	const numbered = /^(?:[ \t]*>)*[ \t]*\d{1,9}[.)](?:[ \t]|$)/;
	return before.slice(start, before.length - end).some((t) => numbered.test(t)) || after.slice(start, after.length - end).some((t) => numbered.test(t));
}

/** Puts numbers in order in each run of numbered items at one level. */
function renumber(doc) {
	if (!numbersChanged(doc)) return;
	const infos = doc.scan();
	const groups = [];
	infos.forEach((x, i) => {
		if (x.blank || x.code) return;
		if (!x.item) {
			while (groups.length && groups[groups.length - 1].w >= x.w) groups.pop();
			return;
		}
		while (groups.length && groups[groups.length - 1].w > x.w) groups.pop();
		const top = groups[groups.length - 1];
		if (top && top.w === x.w && x.numbered && top.n !== null && top.delim === x.delim) {
			top.n++;
			if (top.n !== x.num) doc.edit(doc.lines[i], x.q.length + x.indent.length, numberLength(doc.lines[i].t, x), String(top.n));
			return;
		}
		const group = { w: x.w, n: x.numbered ? x.num : null, delim: x.delim };
		if (top && top.w === x.w) groups[groups.length - 1] = group;
		else groups.push(group);
	});
}

/** How many digits the number of a numbered item has as written, with any leading zeros. */
function numberLength(text, x) {
	return /^\d+/.exec(text.slice(x.q.length + x.indent.length))[0].length;
}

/** Writes `n` as the number of the numbered item on a line. */
function setNumber(doc, l, n) {
	const x = read(l.t);
	if (x.numbered && propo.settings.renumber) doc.edit(l, x.q.length + x.indent.length, numberLength(l.t, x), String(n));
}

function finish(doc) {
	if (propo.settings.renumber) renumber(doc);
	doc.commit();
	return true;
}

function indentItems(editor, out) {
	const { from, to } = editor.selection;
	const doc = open(editor, from, to, true);
	if (!doc) return false;
	const infos = doc.scan();
	const first = doc.indexOf(doc.a.l);
	if (!infos[first].item) return false;
	let sel = doc.indexOf(doc.b.l);
	if (sel > first && doc.b.c === 0) sel--;
	const owner = ownerOf(infos, sel);
	const last = Math.max(sel, subtree(infos, owner < 0 ? sel : owner));
	if (out ? infos[first].indent === "" : previousSibling(infos, first) < 0) return true;
	shift(doc, infos, first, last, out);
	// Under a new parent the numbers begin again.
	if (!out && infos[first].numbered) {
		const after = doc.scan();
		if (previousSibling(after, first) < 0) setNumber(doc, doc.lines[first], 1);
	}
	return finish(doc);
}

function children(text, end, x) {
	if (end >= text.length) return false;
	const next = read(text.slice(end + 1, lineEnd(text, end + 1)));
	return next.depth === x.depth && !next.blank && next.w > x.w;
}

/** A new item under the one at `i`, which gets the text after the caret. */
function addItem(doc, infos, i, col, child) {
	const l = doc.lines[i];
	const x = infos[i];
	let kid = null;
	for (let j = i + 1; child && j < infos.length && !kid; j++) {
		if (infos[j].blank) continue;
		if (infos[j].w <= x.w) break;
		if (infos[j].item) kid = infos[j];
		else break;
	}
	const style = kid ?? x;
	const indent = kid ? kid.indent : child ? x.indent + unitOf(infos) : x.indent;
	const marker = style.numbered
		? String(kid ? kid.num : child ? 1 : x.num + 1) + style.delim
		: style.bullet;
	const prefix = x.q + indent + marker + (style.gap || " ") + (style.box ? "[ ] " : "");
	const tail = l.t.slice(col);
	l.t = l.t.slice(0, col);
	const added = { t: prefix + tail };
	doc.lines.splice(i + 1, 0, added);
	doc.a = doc.b = { l: added, c: prefix.length };
}

function enter(editor, soft) {
	const { from, to } = editor.selection;
	const line = editor.line(from);
	const x = read(line.text);
	if (!x.item || from - line.from < x.start) return false;
	if (soft) {
		if (inProperties(editor.text, from) || editor.math || editor.code?.block) return false;
		const pad = " ".repeat(x.start - x.q.length - x.indent.length);
		editor.insert("\n" + x.q + x.indent + pad);
		return true;
	}
	if (from !== to) return false;
	const empty = x.body.trim() === "";
	const kids = children(editor.text, line.to, x);
	if (!empty && !kids && !(x.numbered && propo.settings.renumber)) return false;
	const doc = open(editor, from, to, true);
	if (!doc) return false;
	const infos = doc.scan();
	const i = doc.indexOf(doc.a.l);
	if (!infos[i].item) return false;
	const l = doc.lines[i];
	if (empty && x.indent) shift(doc, infos, i, subtree(infos, i), true);
	else if (empty && !kids) doc.edit(l, x.q.length, l.t.length - x.q.length, "");
	else addItem(doc, infos, i, from - line.from, kids);
	return finish(doc);
}

function backspace(editor) {
	const { from, to } = editor.selection;
	if (from !== to) return false;
	const line = editor.line(from);
	const x = read(line.text);
	if (!x.item || from - line.from !== x.start || line.from === 0) return false;
	const doc = open(editor, from, to, true);
	if (!doc) return false;
	const infos = doc.scan();
	const i = doc.indexOf(doc.a.l);
	if (i === 0 || !infos[i].item || infos[i - 1].blank || infos[i - 1].code || infos[i - 1].depth !== x.depth) return false;
	const owner = ownerOf(infos, i - 1);
	const last = subtree(infos, i);
	reindent(doc, i + 1, last, x.indent, owner < 0 ? x.indent : infos[owner].indent);
	const prev = doc.lines[i - 1];
	const at = prev.t.length;
	prev.t += doc.lines[i].t.slice(x.start);
	doc.lines.splice(i, 1);
	doc.a = doc.b = { l: prev, c: at };
	return finish(doc);
}

function move(editor, up) {
	const { from, to } = editor.selection;
	const doc = open(editor, from, to, false);
	if (!doc) {
		propo.notice("Put the caret in a list item.");
		return;
	}
	const infos = doc.scan();
	const i = ownerOf(infos, doc.indexOf(doc.a.l));
	if (i < 0 || infos[i].code) {
		propo.notice("Put the caret in a list item.");
		return;
	}
	const last = subtree(infos, i);
	const sibling = up ? previousSibling(infos, i) : nextSibling(infos, i);
	if (sibling >= 0) {
		// The two swap places and what was between them stays between them.
		const [a, b] = up ? [sibling, i] : [i, sibling];
		const aEnd = up ? subtree(infos, sibling) : last;
		const bEnd = up ? last : subtree(infos, sibling);
		const first = doc.lines.slice(a, aEnd + 1);
		const gap = doc.lines.slice(aEnd + 1, b);
		const second = doc.lines.slice(b, bEnd + 1);
		doc.lines.splice(a, bEnd - a + 1, ...second, ...gap, ...first);
		// The numbering of the list goes on from where it began.
		if (infos[a].numbered) setNumber(doc, second[0], infos[a].num);
	} else {
		const parent = parentOf(infos, i);
		if (parent < 0) return;
		const into = up ? parent : subtree(infos, parent) + 1 - (last - i + 1);
		reindent(doc, i, last, infos[i].indent, infos[parent].indent);
		doc.relocate(i, last, into);
		if (up && infos[parent].numbered) setNumber(doc, doc.lines[into], infos[parent].num);
	}
	finish(doc);
}

function selectAll(editor) {
	const everything = () => editor.select(0, editor.text.length);
	const { from, to } = editor.selection;
	if (!propo.settings.selectall) return everything();
	const doc = open(editor, from, from, true);
	if (!doc) return everything();
	const infos = doc.scan();
	const i = doc.indexOf(doc.a.l);
	if (!infos[i].item) return everything();
	let at = doc.base;
	for (let j = 0; j < i; j++) at += doc.lines[j].t.length + 1;
	const last = subtree(infos, i);
	let end = at;
	for (let j = i; j <= last; j++) end += doc.lines[j].t.length + (j < last ? 1 : 0);
	const item = [at + infos[i].start, end];
	if (from > item[0] || to < item[1]) return editor.select(...item);
	const list = [doc.base, doc.base + doc.old.length];
	if (from > list[0] || to < list[1]) return editor.select(...list);
	everything();
}

propo.onKey((editor, { key, shift }) => {
	if (key === "Tab" && propo.settings.tab) return indentItems(editor, shift);
	if (key === "Enter" && shift) return propo.settings.enter && enter(editor, true);
	if (key === "Enter" && propo.settings.enter) return enter(editor, false);
	if (key === "Backspace" && propo.settings.backspace) return backspace(editor);
	return false;
});

propo.addCommand({ id: "move-up", name: "Move Item Up", key: "mod+shift+up", run: (editor) => move(editor, true) });
propo.addCommand({ id: "move-down", name: "Move Item Down", key: "mod+shift+down", run: (editor) => move(editor, false) });
propo.addCommand({ id: "select-all", name: "Select Item, List or Note", key: "mod+a", run: selectAll });
