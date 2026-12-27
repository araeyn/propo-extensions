// Commands that rewrite the selection (or the word, line or paragraph at the caret). Code, formulas,
// properties and web addresses are skipped by the case commands, and the line commands refuse a
// selection with code in it.

const PUA = /[\uE000-\uF8FF]/;
const SPAN = new RegExp([
	"\\\\[!-/:-@\\[-`{-~]",
	"(`+)(?!`)[^\\n]*?(?<!`)\\1(?!`)",
	"!?\\[\\[[^\\]\\n]*\\]\\]",
	"!?\\[(?:[^\\[\\]\\n]|\\[[^\\[\\]\\n]*\\])*\\]\\((?:[^()\\n]|\\([^()\\n]*\\))*\\)",
	"\\[[^\\[\\]\\n]*\\]\\[[^\\[\\]\\n]*\\]",
	"\\[\\^[^\\]\\s]+\\]",
	"<\\/?[A-Za-z!][^<>\\n]*>",
	"<[A-Za-z][A-Za-z0-9+.-]*:[^<>\\s]+>",
	"\\b(?:https?|ftp|file|obsidian):\\/\\/[^\\s<>]*",
	"\\bmailto:[^\\s<>]+",
	"\\bwww\\.[^\\s<>]+",
	"\\$\\$[^\\n]*?\\$\\$",
	"(?<![\\\\$\\w])\\$(?!\\s)[^$\\n]*?[^$\\s\\\\]\\$(?![\\d\\w])",
	"%%[^\\n]*?%%",
	"\\[![^\\]\\n]*\\][+-]?",
	"(?<![\\p{L}\\p{N}&])#[\\p{L}\\p{N}_\\/-]*[\\p{L}_\\/-][\\p{L}\\p{N}_\\/-]*",
	"(?<=\\s)\\^[\\w-]+$",
].join("|"), "gu");
// Code and formulas only, for the link commands.
const CODE = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\$\$[^\n]*?\$\$|(?<![\\$\w])\$(?!\s)[^$\n]*?[^$\s\\]\$(?![\d\w])/g;
const PREFIX = /^(?:[ \t]*>)*[ \t]*(?:#{1,6}[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?)?/;
const WORD = /[\p{L}\p{N}\p{M}'\u2019]/u;
const EXTENSIONS = /\.(?:md|png|jpe?g|gif|svg|webp|pdf|mp3|mp4|wav|ogg|webm|mov|txt|csv|json|canvas|base|docx|xlsx|pptx|zip)$/i;

// ---- Where the note must be left alone --------------------------------------------------------

/** Which lines are in properties, fenced code or a formula block. */
function blockedLines(text) {
	const lines = text.split("\n");
	const blocked = new Array(lines.length).fill(false);
	let i = 0;
	if (/^---[ \t]*$/.test(lines[0])) {
		let j = 1;
		while (j < lines.length && !/^(?:---|\.\.\.)[ \t]*$/.test(lines[j])) j++;
		if (j < lines.length) {
			for (; i <= j; i++) blocked[i] = true;
		}
	}
	let fence = null;
	let math = false;
	for (; i < lines.length; i++) {
		const body = lines[i].replace(/^(?:[ \t]*>)*/, "");
		if (fence) {
			blocked[i] = true;
			if (new RegExp(`^[ \\t]*${fence.ch}{${fence.len},}[ \\t]*$`).test(body)) fence = null;
			continue;
		}
		if (math) {
			blocked[i] = true;
			if (body.includes("$$")) math = false;
			continue;
		}
		const f = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(body);
		if (f && !(f[1][0] === "`" && f[2].includes("`"))) {
			blocked[i] = true;
			fence = { ch: f[1][0], len: f[1].length };
		} else if (/^[ \t]*\$\$/.test(body)) {
			blocked[i] = true;
			math = body.split("$$").length === 2;
		}
	}
	return blocked;
}

function mask(text, pattern) {
	const spans = [];
	const hidden = text.replace(pattern, (found) => {
		spans.push(found);
		return String.fromCharCode(0xe000 + spans.length - 1);
	});
	return { text: hidden, spans };
}

function restore(text, spans) {
	return text.replace(/[\uE000-\uF8FF]/g, (c) => spans[c.charCodeAt(0) - 0xe000]);
}

/** Runs `fn` on text with what matches `pattern` hidden; text with private characters is left as it is. */
function hiding(text, pattern, fn) {
	if (PUA.test(text)) return text;
	const m = mask(text, pattern);
	return restore(fn(m.text), m.spans);
}

// ---- Reaching the text a command is for -------------------------------------------------------

function lineStart(text, at) {
	return at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
}

function lineEnd(text, at) {
	const end = text.indexOf("\n", at);
	return end < 0 ? text.length : end;
}

function lineNumber(text, at) {
	let n = 0;
	for (let i = text.indexOf("\n"); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) n++;
	return n;
}

/** The whole lines of the selection, or the paragraph around the caret. */
function lineSpan(editor) {
	const text = editor.text;
	const { from, to } = editor.selection;
	if (from !== to) {
		const end = text[to - 1] === "\n" ? to - 1 : lineEnd(text, to);
		return { from: lineStart(text, from), to: Math.max(end, lineStart(text, from)), selected: true };
	}
	let start = lineStart(text, from);
	let end = lineEnd(text, from);
	if (text.slice(start, end).trim() === "") return { from: start, to: start, selected: false };
	while (start > 0) {
		const before = lineStart(text, start - 1);
		if (text.slice(before, start - 1).trim() === "") break;
		start = before;
	}
	while (end < text.length) {
		const next = lineEnd(text, end + 1);
		if (text.slice(end + 1, next).trim() === "") break;
		end = next;
	}
	return { from: start, to: end, selected: false };
}

function hasBlocked(editor, from, to) {
	const text = editor.text;
	const blocked = blockedLines(text);
	const first = lineNumber(text, from);
	const last = lineNumber(text, to);
	for (let i = first; i <= last; i++) if (blocked[i]) return true;
	return false;
}

/** Replaces only what differs inside [from, to] and puts the selection or caret back. */
function put(editor, from, to, next, selected) {
	const old = editor.text.slice(from, to);
	const caret = editor.caret;
	if (next === old) return false;
	const max = Math.min(old.length, next.length);
	let a = 0;
	while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
	let b = 0;
	while (b < max - a && old.charCodeAt(old.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
	if (a > 0 && /[\ud800-\udbff]/.test(old[a - 1])) a--;
	if (b > 0 && /[\udc00-\udfff]/.test(old[old.length - b])) b--;
	editor.replace(from + a, to - b, next.slice(a, next.length - b));
	if (selected) editor.select(from, from + next.length);
	// Past the change it goes along with its text, and inside it stays about where it was.
	else if (caret > from + a && caret < to - b) editor.select(Math.min(caret, from + next.length - b));
	return true;
}

// ---- Case ------------------------------------------------------------------------------------

function capital(word) {
	const upper = word[0].toUpperCase();
	return /^\p{Ll}$/u.test(word[0]) && upper.length === 1 ? upper + word.slice(1) : word;
}

function minorWords() {
	return new Set(String(propo.settings.minor).toLowerCase().split(/\s+/).filter(Boolean));
}

const WORDS = /[\p{L}\p{N}\p{M}'\u2019\uE000-\uF8FF]+(?:-[\p{L}\p{N}\p{M}'\u2019\uE000-\uF8FF]+)*/gu;

function titleLine(text, allCaps) {
	const minor = minorWords();
	const found = [...text.matchAll(WORDS)];
	let out = "";
	let at = 0;
	found.forEach((m, n) => {
		const edge = n === 0 || n === found.length - 1 || /:\s*$/.test(text.slice(0, m.index));
		const parts = m[0].split("-").map((part, k) => {
			const lower = allCaps ? part.toLowerCase() : part;
			if (!/^\p{Ll}[\p{Ll}\p{M}'\u2019]*$/u.test(lower)) return lower;
			return (k === 0 && edge) || !minor.has(lower) ? capital(lower) : lower;
		});
		out += text.slice(at, m.index) + parts.join("-");
		at = m.index + m[0].length;
	});
	return out + text.slice(at);
}

function sentenceLines(parts, skip, allCaps) {
	return parts.map((line, i) => {
		if (skip[i]) return line;
		const prefix = PREFIX.exec(line)[0];
		const lowered = line.slice(prefix.length).replace(WORDS, (word) =>
			allCaps || /^\p{Lu}[\p{Ll}\p{M}'\u2019]+$/u.test(word) ? word.toLowerCase() : word);
		const before = i > 0 ? parts[i - 1] : "";
		const starts = i === 0 || before.trim() === "" || skip[i - 1] || prefix.trim() !== "" || /[.!?\u2026:]["'\u201d\u2019)\]]*\s*$/.test(before);
		const body = lowered.replace(/(^|[.!?\u2026]["'\u201d\u2019)\]]*\s+)(\p{L})/gu, (m, lead, c, at) =>
			lead === "" && !starts ? m : lead + capital(c));
		return prefix + body;
	});
}

/** The converted lines. Inline code, formulas and addresses stay as they are. */
function convertCase(kind, parts, skip) {
	const hidden = parts.map((line, i) => (skip[i] || PUA.test(line) ? null : mask(line, SPAN)));
	const letters = hidden.map((h) => h?.text ?? "").join("\n");
	const allCaps = !/\p{Ll}/u.test(letters);
	const work = hidden.map((h, i) => (h ? h.text : parts[i]));
	let out;
	if (kind === "upper") out = work.map((t) => t.toUpperCase());
	else if (kind === "lower") out = work.map((t) => t.toLowerCase());
	else if (kind === "title") out = work.map((t, i) => (skip[i] ? t : titleLine(t, allCaps)));
	else out = sentenceLines(work, skip.map((s, i) => s || !hidden[i]), allCaps);
	return out.map((t, i) => (hidden[i] ? restore(t, hidden[i].spans) : parts[i]));
}

/** What the case commands work on: the selection, or the word at the caret. */
function caseRange(editor) {
	const { from, to } = editor.selection;
	if (from !== to) return { from, to, selected: true };
	const text = editor.text;
	const line = editor.line();
	let start = from;
	let end = from;
	while (start > line.from && WORD.test(text[start - 1])) start--;
	while (end < line.to && WORD.test(text[end])) end++;
	return start === end ? null : { from: start, to: end, selected: false };
}

function changeCase(editor, kind) {
	const range = caseRange(editor);
	if (!range) return propo.notice("Select some text first.");
	const text = editor.text;
	const blocked = blockedLines(text);
	const first = lineNumber(text, range.from);
	const parts = text.slice(range.from, range.to).split("\n");
	const skip = parts.map((_, i) => blocked[first + i]);
	const next = convertCase(kind, parts, skip).join("\n");
	if (!put(editor, range.from, range.to, next, range.selected)) propo.notice("Nothing to change.");
}

const CYCLE = ["upper", "lower", "title", "sentence"];

function cycleCase(editor) {
	const range = caseRange(editor);
	if (!range) return propo.notice("Select some text first.");
	const text = editor.text;
	const blocked = blockedLines(text);
	const first = lineNumber(text, range.from);
	const parts = text.slice(range.from, range.to).split("\n");
	const skip = parts.map((_, i) => blocked[first + i]);
	const old = parts.join("\n");
	const results = CYCLE.map((kind) => convertCase(kind, parts, skip).join("\n"));
	const at = results.indexOf(old);
	for (let step = 1; step <= CYCLE.length; step++) {
		const next = results[(at + step + CYCLE.length) % CYCLE.length];
		if (next !== old) return put(editor, range.from, range.to, next, range.selected);
	}
	propo.notice("Nothing to change.");
}

for (const [id, name, kind] of [
	["upper", "Upper Case", "upper"], ["lower", "Lower Case", "lower"],
	["title", "Title Case", "title"], ["sentence", "Sentence Case", "sentence"],
]) propo.addCommand({ id, name, run: (editor) => changeCase(editor, kind) });
propo.addCommand({ id: "cycle", name: "Cycle Case", key: "mod+shift+u", run: cycleCase });

// ---- Identifier cases ------------------------------------------------------------------------

function wordsOf(text) {
	const spaced = text
		.replace(/['\u2019]/g, "")
		.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
		.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");
	return spaced.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

const STYLES = {
	slug: (words) => words.map((w) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()).join("-"),
	snake: (words) => words.map((w) => w.toLowerCase()).join("_"),
	camel: (words) => words.map((w, i) => (i === 0 ? w.toLowerCase() : capital(w.toLowerCase()))).join(""),
	pascal: (words) => words.map((w) => capital(w.toLowerCase())).join(""),
};

function restyle(editor, style) {
	const text = editor.text;
	const { from, to } = editor.selection;
	const blocked = blockedLines(text);
	let start = from;
	let end = to;
	if (from === to) {
		const line = editor.line();
		const prefix = PREFIX.exec(line.text)[0];
		start = line.from + prefix.length;
		end = line.to;
	}
	const first = lineNumber(text, start);
	const atLineStart = start === lineStart(text, start);
	const parts = text.slice(start, end).split("\n").map((part, i) => {
		if (blocked[first + i]) return part;
		const prefix = i > 0 || atLineStart ? PREFIX.exec(part)[0] : "";
		const words = wordsOf(part.slice(prefix.length));
		return words.length ? prefix + STYLES[style](words) : part;
	});
	const next = parts.join("\n");
	if (start === end) return propo.notice("Select some text first.");
	if (!put(editor, start, end, next, from !== to)) propo.notice("Nothing to change.");
}

for (const [id, name, style] of [
	["slug", "Slug Case", "slug"], ["snake", "Snake Case", "snake"],
	["camel", "Camel Case", "camel"], ["pascal", "Pascal Case", "pascal"],
]) propo.addCommand({ id, name, run: (editor) => restyle(editor, style) });

// ---- Headings --------------------------------------------------------------------------------

function moveHeading(editor, up) {
	const { from, to } = editor.selection;
	const range = from === to ? { from: lineStart(editor.text, from), to: lineEnd(editor.text, from), selected: false } : lineSpan(editor);
	const text = editor.text;
	const blocked = blockedLines(text);
	const first = lineNumber(text, range.from);
	const next = text.slice(range.from, range.to).split("\n").map((line, i) => {
		if (blocked[first + i] || line.trim() === "" || /^(?:[ \t]|>|[-*+][ \t]|\d{1,9}[.)][ \t]|\|)/.test(line)) return line;
		const m = /^(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
		if (!m) return line;
		const level = Math.min(Math.max(m[1].length + (up ? -1 : 1), 1), 6);
		return `${"#".repeat(level)} ${m[2] ?? ""}`.replace(/ $/, "");
	}).join("\n");
	if (!put(editor, range.from, range.to, next, range.selected)) propo.notice("Nothing to change.");
}

propo.addCommand({ id: "heading-up", name: "Raise Heading", run: (editor) => moveHeading(editor, true) });
propo.addCommand({ id: "heading-down", name: "Lower Heading", run: (editor) => moveHeading(editor, false) });

// ---- Lines -----------------------------------------------------------------------------------

function sortKey(line) {
	return line.replace(/^[ \t]*(?:[-*+][ \t]+(?:\[.\][ \t]+)?)?/, "").toLowerCase();
}

function natural(a, b) {
	const x = sortKey(a).split(/(\d+)/);
	const y = sortKey(b).split(/(\d+)/);
	for (let i = 0; i < Math.min(x.length, y.length); i++) {
		if (i % 2) {
			const d = Number(x[i]) - Number(y[i]);
			if (d) return d;
		} else if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
	}
	if (x.length !== y.length) return x.length - y.length;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Runs `fn` on each run of lines with text in it, keeping the blank lines where they are. */
function perRun(lines, fn) {
	const out = [];
	let run = [];
	const flush = () => {
		out.push(...fn(run));
		run = [];
	};
	for (const line of lines) {
		if (line.trim() === "") {
			flush();
			out.push(line);
		} else run.push(line);
	}
	flush();
	return out;
}

function ruleOf(line) {
	return /^(?:[ \t]*>)*[ \t]*/.exec(line)[0];
}

const HARD_BREAK = / {2}$|\\$/;
const STRUCTURE = /^(?:#{1,6}(?:[ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t]|\||<|(?:[-*_][ \t]*){3,}$|\[\^[^\]\s]+\]:)/;

function joinParagraphs(lines) {
	const out = [];
	for (const line of lines) {
		const prev = out[out.length - 1];
		if (prev === undefined || prev.trim() === "" || line.trim() === "") {
			out.push(line);
			continue;
		}
		const pq = /^(?:[ \t]*>)*[ \t]?/.exec(prev)[0];
		const lq = /^(?:[ \t]*>)*[ \t]?/.exec(line)[0];
		const body = line.slice(lq.length).trim();
		const before = prev.slice(pq.length);
		const joinable = pq.replace(/\s/g, "") === lq.replace(/\s/g, "") && !HARD_BREAK.test(prev)
			&& !STRUCTURE.test(body) && !/^(?:#{1,6}(?:[ \t]|$)|\||<|(?:[-*_][ \t]*){3,}$)/.test(before.trim());
		if (!joinable) {
			out.push(line);
			continue;
		}
		const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
		const glue = cjk.test(prev.slice(-1)) && cjk.test(body[0]) ? "" : " ";
		out[out.length - 1] = prev.replace(/[ \t]+$/, "") + glue + body;
	}
	return out;
}

function toBullets(lines) {
	return lines.map((line) => {
		if (line.trim() === "" || /^(?:[ \t]*>|[ \t]*#{1,6}[ \t]|[ \t]*\|)/.test(line)) return line;
		const m = /^([ \t]*)(?:([-*+])|\d{1,9}[.)])([ \t]+)(.*)$/.exec(line);
		if (m && m[2]) return line;
		if (m) return `${m[1]}${propo.settings.bullet} ${m[4]}`;
		const indent = /^[ \t]*/.exec(line)[0];
		return `${indent}${propo.settings.bullet} ${line.slice(indent.length)}`;
	});
}

function toNumbers(lines) {
	let counters = [];
	return lines.map((line) => {
		if (line.trim() === "") {
			counters = [];
			return line;
		}
		if (/^(?:[ \t]*>|[ \t]*#{1,6}[ \t]|[ \t]*\|)/.test(line)) return line;
		const indent = /^[ \t]*/.exec(line)[0];
		const w = [...indent].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0);
		while (counters.length && counters[counters.length - 1].w > w) counters.pop();
		if (!counters.length || counters[counters.length - 1].w < w) counters.push({ w, n: 0 });
		const top = counters[counters.length - 1];
		top.n++;
		const rest = line.slice(indent.length).replace(/^(?:[-*+]|\d{1,9}[.)])[ \t]+/, "");
		return `${indent}${top.n}. ${rest}`;
	});
}

function openTasksFirst(lines) {
	const task = (line) => /^([ \t]*)[-*+][ \t]+\[(.)\]/.exec(line);
	const tasks = lines.map(task).filter(Boolean);
	if (!tasks.length) return lines;
	const base = Math.min(...tasks.map((m) => m[1].length));
	const groups = [];
	for (const line of lines) {
		const m = task(line);
		const last = groups[groups.length - 1];
		if (m && m[1].length === base) groups.push({ lines: [line], done: /[xX-]/.test(m[2]), task: true });
		else if (last && last.task && line.trim() !== "" && /^[ \t]*/.exec(line)[0].length > base) last.lines.push(line);
		else groups.push({ lines: [line], task: false });
	}
	const out = [];
	for (let i = 0; i < groups.length; i++) {
		if (!groups[i].task) {
			out.push(...groups[i].lines);
			continue;
		}
		let end = i;
		while (groups[end + 1]?.task) end++;
		const run = groups.slice(i, end + 1);
		out.push(...[...run.filter((g) => !g.done), ...run.filter((g) => g.done)].flatMap((g) => g.lines));
		i = end;
	}
	return out;
}

const LINE_COMMANDS = [
	["sort", "Sort Lines", (lines) => perRun(lines, (run) => run.slice().sort(natural))],
	["sort-descending", "Sort Lines Descending", (lines) => perRun(lines, (run) => run.slice().sort((a, b) => natural(b, a)))],
	["reverse", "Reverse Lines", (lines) => lines.slice().reverse()],
	["unique", "Remove Duplicate Lines", (lines) => {
		const seen = new Set();
		return lines.filter((line) => line.trim() === "" || !seen.has(line) && seen.add(line));
	}],
	["blanks", "Remove Blank Lines", (lines) => lines.filter((line) => line.trim() !== "")],
	["join", "Join Broken Paragraphs", joinParagraphs],
	["bullets", "Lines to Bullets", toBullets],
	["numbers", "Lines to Numbers", toNumbers],
	["tasks", "Open Tasks First", openTasksFirst],
];

function changeLines(editor, id, fn) {
	const span = lineSpan(editor);
	if (!span.selected && span.from === span.to) return propo.notice("Put the caret in some lines first.");
	if (id === "blanks" && !span.selected) return propo.notice("Select some lines first.");
	if (hasBlocked(editor, span.from, span.to)) return propo.notice("The lines have code or properties in them.");
	const next = fn(editor.text.slice(span.from, span.to).split("\n")).join("\n");
	if (!put(editor, span.from, span.to, next, span.selected)) propo.notice("Nothing to change.");
}

for (const [id, name, fn] of LINE_COMMANDS) propo.addCommand({ id, name, run: (editor) => changeLines(editor, id, fn) });

// ---- Links -----------------------------------------------------------------------------------

const WIKI = /(?<!!)\[\[([^\]\n|#]*)(#[^\]\n|]*)?(?:\|([^\]\n]*))?\]\]/g;
const MARKDOWN = /(?<!!)\[([^\]\n|]*)\]\((?:<([^>\n]*)>|([^)\s\n]*))\)/g;
const ANY_LINK = /(?<!!)\[\[([^\]\n|#]*)(#[^\]\n|]*)?(?:\|([^\]\n]*))?\]\]|(?<!!)\[([^\]\n]*)\]\((?:<[^>\n]*>|[^)\s\n]*)\)|(?<!!)\[([^\]\n]+)\]\[[^\]\n]*\]/g;

function encode(path) {
	return encodeURI(path).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace("%5E", "^");
}

function plainWords(m, target, heading, alias, text, reference) {
	if (text !== undefined) return text;
	if (reference !== undefined) return reference;
	if (alias !== undefined && alias !== "") return alias;
	const section = heading && !heading.startsWith("#^") ? heading.slice(1) : "";
	return [target, section].filter(Boolean).join(" > ");
}

function wikiToMarkdown(m, target, heading = "", alias) {
	const section = heading.startsWith("#^") ? "" : heading.slice(1);
	const label = alias !== undefined && alias !== "" ? alias : [target, section].filter(Boolean).join(" > ");
	const path = target === "" ? "" : EXTENSIONS.test(target) ? target : `${target}.md`;
	return `[${label}](${encode(path)}${encode(heading)})`;
}

function markdownToWiki(m, label, angled, plain) {
	const dest = angled ?? plain;
	if (dest === undefined || dest === "" || /^[a-z][a-z0-9+.-]*:/i.test(dest) || dest.startsWith("//") || label.includes("|")) return m;
	let decoded;
	try {
		decoded = decodeURI(dest);
	} catch {
		return m;
	}
	const hash = decoded.indexOf("#");
	const file = (hash < 0 ? decoded : decoded.slice(0, hash)).replace(/\.md$/i, "");
	const heading = hash < 0 ? "" : decoded.slice(hash);
	const same = label === file || label === [file, heading.slice(1)].filter(Boolean).join(" > ") || (file === "" && label === heading.slice(1));
	return `[[${file}${heading}${same || label === "" ? "" : `|${label}`}]]`;
}

function convertLinks(editor, pattern, fn, none) {
	const text = editor.text;
	const { from, to } = editor.selection;
	const start = from === to ? 0 : from;
	const end = from === to ? text.length : to;
	const blocked = blockedLines(text);
	const first = lineNumber(text, start);
	const next = text.slice(start, end).split("\n").map((line, i) => (blocked[first + i] ? line : hiding(line, CODE, (hidden) => hidden.replace(pattern, fn)))).join("\n");
	if (!put(editor, start, end, next, from !== to)) propo.notice(none);
}

propo.addCommand({ id: "to-markdown", name: "Wiki Links to Markdown Links", run: (editor) => convertLinks(editor, WIKI, wikiToMarkdown, "No wiki links to change.") });
propo.addCommand({ id: "to-wiki", name: "Markdown Links to Wiki Links", run: (editor) => convertLinks(editor, MARKDOWN, markdownToWiki, "No Markdown links to change.") });

propo.addCommand({
	id: "unlink", name: "Links to Plain Words",
	run(editor) {
		const { from, to } = editor.selection;
		if (from !== to) return convertLinks(editor, ANY_LINK, (m, t, h, a, text, ref) => plainWords(m, t, h, a, text, ref), "No links to change.");
		const line = editor.line();
		const at = from - line.from;
		const masked = PUA.test(line.text) ? null : mask(line.text, CODE);
		if (!masked) return;
		for (const m of masked.text.matchAll(ANY_LINK)) {
			if (at < m.index || at > m.index + m[0].length) continue;
			const words = plainWords(m[0], m[1], m[2], m[3], m[4], m[5]);
			const next = masked.text.slice(0, m.index) + words + masked.text.slice(m.index + m[0].length);
			put(editor, line.from, line.to, restore(next, masked.spans), false);
			editor.select(line.from + m.index + words.length);
			return;
		}
		propo.notice("Put the caret in a link first.");
	},
});

// ---- Web addresses ---------------------------------------------------------------------------

/** Decodes letters, digits and non-ASCII characters but keeps what has a meaning in an address. */
function decodeAddress(text) {
	return text
		.replace(/(?:%[89A-Fa-f][0-9A-Fa-f])+/g, (run) => {
			try {
				const decoded = decodeURIComponent(run);
				return /[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(decoded) ? run : decoded;
			} catch {
				return run;
			}
		})
		.replace(/%([2-7][0-9A-Fa-f])/g, (m, hex) => {
			const c = String.fromCharCode(parseInt(hex, 16));
			return /[A-Za-z0-9\-._~]/.test(c) ? c : m;
		});
}

propo.addCommand({
	id: "decode", name: "Decode Web Address",
	run(editor) {
		const { from, to } = editor.selection;
		let start = from;
		let end = to;
		if (from === to) {
			const line = editor.line();
			const stop = /[\s<>"]/;
			while (start > line.from && !stop.test(editor.text[start - 1])) start--;
			while (end < line.to && !stop.test(editor.text[end])) end++;
		}
		const next = decodeAddress(editor.text.slice(start, end));
		if (start === end || !put(editor, start, end, next, from !== to)) propo.notice("Nothing to decode.");
	},
});
