// LaTeX Suite for Propo: a port of the Obsidian plugin by artisticat1 and others, under its MIT
// License (see LICENSE). https://github.com/artisticat1/obsidian-latex-suite
"use strict";

const ALL_MACROS = propo.files["macros.txt"].trim().split("\n").map((name) => "\\" + name);

const WORD_DELIMITERS = "., +-\n\t:;!?\\/{}[]()=~$'\"|`<>*^%#@&";
const FRACTION = "\\frac";
const FRACTION_BREAKS = " $([{\n+-=\t&<>";
const GREEK = "alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|Theta|iota|kappa|lambda|Lambda|mu|nu|omicron|xi|Xi|pi|Pi|rho|sigma|Sigma|tau|upsilon|Upsilon|varphi|phi|Phi|chi|psi|Psi|omega|Omega";
const SPACED = new RegExp(`(${GREEK}|cdot) ([^ ])`, "g");
const MATRICES = new Set(["pmatrix", "cases", "align", "gather", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "array", "matrix", "aligned"]);
const MATRIX_MACROS = new Set(["eqalign"]);
const ENLARGING = ["\\sum", "\\int", "\\frac", "\\prod", "\\bigcup", "\\bigcap"];
const CLOSING = new Set([")", "]", "\\rbrack", "\\}", "\\rbrace", "\\rangle", "\\rvert", "\\rVert", "\\rfloor", "\\rceil", "\\urcorner", "}"]);
const LEFT = new Set(["\\left", "\\bigl", "\\Bigl", "\\biggl", "\\Biggl"]);
const RIGHT = new Set(["\\right", "\\bigr", "\\Bigr", "\\biggr", "\\Biggr"]);
const SIZES = new Set([...LEFT, ...RIGHT, "\\big", "\\Big", "\\bigg", "\\Bigg"]);
const DELIMITERS = new Set([
	"(", ")", "[", "]", "\\lbrack", "\\rbrack", "\\{", "\\}", "\\lbrace", "\\rbrace", "<", ">", "\\langle", "\\rangle", "\\lt", "\\gt",
	"|", "\\vert", "\\lvert", "\\rvert", "\\|", "\\Vert", "\\lVert", "\\rVert", "\\lfloor", "\\rfloor", "\\lceil", "\\rceil",
	"\\ulcorner", "\\urcorner", "/", "\\\\", "\\backslash", "\\uparrow", "\\downarrow", "\\Uparrow", "\\Downarrow", ".",
]);
const PAIRS = {
	"{": "}", "[": "]", "(": ")", "\\{": "\\}", "\\langle": "\\rangle", "\\lvert": "\\rvert", "\\lVert": "\\rVert", "\\lbrace": "\\rbrace",
	"\\lbrack": "\\rbrack", "\\lceil": "\\rceil", "\\lfloor": "\\rfloor", "\\lgroup": "\\rgroup", "\\ulcorner": "\\urcorner",
	"\\llcorner": "\\lrcorner", "\\lmoustache": "\\rmoustache", "\\lparen": "\\rparen",
};
const OPENERS = Object.fromEntries(Object.entries(PAIRS).map(([open, close]) => [close, open]));

/** What of a macro is words, where math snippets stay out, by which of its arguments. */
const TEXT_MACROS = {
	text: [0], textrm: [0], textup: [0], textit: [0], textbf: [0], textsf: [0], texttt: [0], textnormal: [0], clap: [0], textllap: [0],
	textrlap: [0], textclap: [0], hbox: [0], mbox: [0], fbox: [0], framebox: [0], colorbox: [1], fcolorbox: [2],
};
/** The same for names, colours and the like, where no snippet runs unless it asks to. */
const BARE_MACROS = {
	tag: [0], begin: [0], end: [0], mmlToken: [0, 1], unicode: [0], textcolor: [0], color: [0], colorbox: [0], fcolorbox: [0, 1], style: [0], operatorname: [0],
};

// ---- Where the caret is -----------------------------------------------------------------------

/** The commands, marks and letters of `text`, each with its place. */
function tokenize(text) {
	return Array.from(text.matchAll(/\\[A-Za-z]+\*?|\\[\s\S]|[\s\S]/g), (match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
}

/** The macros and environments around `at` in the formula `tex`, the innermost first. */
function scopes(tex, at) {
	const open = [];
	// The command whose arguments may follow, and how many it has had.
	let command = null, count = 0;
	const tokens = tokenize(tex);
	for (let index = 0; index < tokens.length; index++) {
		const { text, start, end } = tokens[index];
		if (start >= at) break;
		if (text === "\\begin" || text === "\\end") {
			const name = /^\s*\{([^{}]*)\}/.exec(tex.slice(end));
			const past = name ? end + name[0].length : -1;
			if (name && past <= at) {
				if (text === "\\begin") {
					open.push({ kind: "environment", name: name[1], from: past, start });
				} else {
					const last = open.findLastIndex((scope) => scope.kind === "environment" && scope.name === name[1]);
					if (last >= 0) open.length = last;
				}
				while (index + 1 < tokens.length && tokens[index + 1].start < past) index++;
				command = null;
				continue;
			}
		}
		if (/^\\[A-Za-z]/.test(text)) {
			command = text.slice(1); count = 0;
		} else if (text === "^" || text === "_") {
			command = text; count = 0;
		} else if (text === "{") {
			open.push({ kind: command ? "command" : "group", name: command ?? "", argument: count, from: end, start });
			command = null;
		} else if (text === "}") {
			const last = open.findLastIndex((scope) => scope.kind !== "environment");
			if (last >= 0) {
				const closed = open[last];
				open.length = last;
				// Another argument of the same command may come next.
				command = closed.kind === "command" ? closed.name : null;
				count = closed.argument + 1;
			}
		} else if (text === "[" && command) {
			const past = tex.slice(end, at).search(/\]/);
			if (past < 0) command = null;
			else while (index + 1 < tokens.length && tokens[index + 1].start <= end + past) index++;
		} else if (!/\s/.test(text)) {
			command = null;
		}
	}
	return open.reverse();
}

const taken = (macros, scope) => macros.some((macro) => macro.name === scope.name && (!macro.arguments || macro.arguments.includes(scope.argument)));

class Context {
	constructor(page) {
		this.page = page;
		const { math, code } = page;
		this.math = math;
		this.code = code;
		this.scopes = math ? scopes(page.text.slice(math.from, math.to), page.caret - math.from) : [];
		const macro = this.scopes.find((scope) => scope.kind === "command");
		this.words = !!macro && !!TEXT_MACROS[macro.name]?.includes(macro.argument);
		this.bare = !!macro && !!BARE_MACROS[macro.name]?.includes(macro.argument);
		this.mode = {
			text: !math && !code, inlineMath: !!math && !math.display, blockMath: !!math && math.display && !math.fenced, codeMath: !!math?.fenced,
			codeBlock: code?.block ? code.language : false, code: !!code && !code.block, textEnv: this.words, snippetlessEnv: this.bare,
			inMath: () => !!math, inEquation: () => !!math && !math.fenced, strictlyInMath: () => !!math && !this.words,
		};
	}
	get strictly() { return !!this.math && !this.words; }
	inMath() { return !!this.math; }
}

// ---- Snippets ---------------------------------------------------------------------------------

/** Text with places in it for the caret to go to: `insert` from Obsidian's snippet files. */
class Piece {
	constructor(make) { this.make = make; }
}
const textPiece = (text) => new Piece(() => ({ insert: String(text), stops: [] }));
const stopPiece = (index, insert = "") => new Piece(() => ({ insert, stops: [{ index, from: 0, to: insert.length }] }));
const capturePiece = (name, otherwise = "") => new Piece(({ match, groups }) => ({ insert: (typeof name === "number" ? match[name] : groups[name]) ?? otherwise, stops: [] }));

function join(pieces, captures) {
	let insert = "";
	const stops = [];
	for (const piece of pieces) {
		const made = piece.make(captures);
		stops.push(...made.stops.map((stop) => ({ ...stop, from: stop.from + insert.length, to: stop.to + insert.length })));
		insert += made.insert;
	}
	return { insert, stops };
}

/** Reads `$0` and `${1:words}` as places for the caret. */
function withStops(text) {
	let insert = "", offset = 0;
	const stops = [];
	for (const match of text.matchAll(/\$(\d)|\$\{(\d+):([^}]*)\}/g)) {
		insert += text.slice(offset, match.index);
		const words = match[3] ?? "";
		stops.push({ index: Number(match[1] ?? match[2]), from: insert.length, to: insert.length + words.length });
		insert += words;
		offset = match.index + match[0].length;
	}
	return { insert: insert + text.slice(offset), stops };
}

const macroList = (macros) => (macros ?? []).map((macro) => typeof macro === "string" ? { name: macro, arguments: [0] } : macro);

/** A test of a note's path, for `includedPaths`. */
function glob(pattern) {
	const source = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?|\*|\?/g, (mark) => mark.startsWith("**") ? ".*" : mark === "*" ? "[^/]*" : "[^/]");
	const test = new RegExp(`^${source}$`);
	return ({ path }) => test.test(path);
}

function readSnippet(raw, variables) {
	const { options, replacement } = raw;
	if (typeof options !== "string") throw new Error("a snippet has no options");
	if (raw.trigger === undefined && !raw.triggerKey) throw new Error("a snippet has no trigger");
	const filled = (text) => Object.entries(variables).reduce((text, [name, value]) => text.replaceAll(name, value), text);
	const has = (flag) => options.includes(flag);
	const regex = has("r") || raw.trigger instanceof RegExp;
	const source = raw.trigger instanceof RegExp ? raw.trigger.source : raw.trigger ?? "";
	const visual = !regex && (has("v") || (typeof replacement === "string" && replacement.includes("${VISUAL}") && source.length <= 1));
	const flags = [...new Set((raw.trigger instanceof RegExp ? raw.trigger.flags : "") + (raw.flags ?? ""))].filter((flag) => "imsuv".includes(flag)).join("");
	const trigger = filled(source);
	const after = raw.triggerAfter;
	const math = has("m") || ((has("T")) && !has("M") && !has("n"));
	const mode = {
		block: math || has("M"), inline: math || has("n"), text: has("t"), words: has("T"),
		codeBlock: raw.language ?? (has("c") ? true : false), code: has("C"), all: false,
	};
	// With no mode at all it runs everywhere, as in Obsidian.
	if (!mode.block && !mode.inline && !mode.text && mode.codeBlock === false && !mode.code) {
		Object.assign(mode, { block: true, inline: true, text: true, words: true, codeBlock: true, code: true, all: true });
	}
	return {
		source: raw, regex, visual, mode, replacement,
		trigger: regex ? new RegExp(`(?:${trigger})$`, flags) : trigger,
		length: source.length,
		after: after instanceof RegExp ? new RegExp(`^(?:${filled(after.source)})`, after.flags.replace(/[gy]/g, "")) : after === undefined ? undefined : regex ? new RegExp(`^(?:${filled(after)})`, flags) : filled(after),
		automatic: has("A") && !visual, word: has("w"), keepsKey: !has("U"),
		priority: raw.priority ?? 0, triggerKey: raw.triggerKey ?? "",
		excludedMacros: [...macroList(raw.excludedMacros), ...(trigger === "->" ? macroList(["ce"]) : trigger === "([A-Za-z])(\\d)" ? macroList(["ce", "pu"]) : [])],
		excludedEnvironments: raw.excludedEnvironments ?? [], includedMacros: macroList(raw.includedMacros),
		paths: [raw.includedPaths ?? []].flat().map((path) => typeof path === "string" ? glob(path) : path),
		context: [raw.context ?? []].flat(),
	};
}

/** Runs a snippet file written for Obsidian, whose array is what it exports. */
function readFile(text, require) {
	const exported = /(^|\n)[ \t]*export\s+default\b/;
	const script = exported.test(text) ? text.replace(exported, "$1__file.value =") : `__file.value = ${text}`;
	const file = {};
	new Function("__file", "require", "window", script)(file, require, {});
	return file.value;
}

let variables = {};
let snippets = [];
let ours = [];

const suite = {
	get snippetVariables() { return variables; },
	ALL_MACROS,
	tabstop_node: stopPiece, text_node: textPiece, capture_node: capturePiece,
	// These have to do with parts of Obsidian that Propo has none of.
	addRawConcealMaps() {}, addMathlessMacros() {}, addUpdateHandler() {},
};
function require(name) {
	if (name === "latex-suite") return suite;
	throw new Error(`There is no module ${name} in Propo`);
}

function readSnippets(text, name) {
	const raw = readFile(text, require);
	if (!Array.isArray(raw)) throw new Error(`${name} has to be a list of snippets`);
	return raw.flat().map((snippet) => {
		try { return readSnippet(snippet, variables); } catch (error) {
			throw new Error(`${name}: ${error.message} (trigger ${snippet?.trigger})`);
		}
	}).sort((a, b) => b.priority - a.priority || b.length - a.length);
}

function load() {
	const own = (name) => propo.files[name] !== propo.files[`default/${name}`];
	const read = (name, use) => {
		if (own(name)) {
			try { return use(propo.files[name]); } catch (error) {
				propo.notice(`LaTeX Suite uses its own ${name}, as yours has a mistake: ${error.message}`);
			}
		}
		return use(propo.files[`default/${name}`]);
	};
	variables = read("variables.js", (text) => Object.fromEntries(Object.entries(readFile(text, require)).map(([name, value]) => [name.startsWith("${") ? name : `\${${name}}`, value])));
	ours = readSnippets(propo.files["default/snippets.js"], "snippets.js");
	snippets = own("snippets.js") ? read("snippets.js", (text) => readSnippets(text, "snippets.js")) : ours;
}

function runsIn(snippet, { mode }, included) {
	const own = snippet.mode;
	if (mode.snippetlessEnv && !included) return false;
	if ((own.inline && mode.inlineMath) || (own.block && mode.blockMath) || ((own.inline || own.block) && mode.codeMath)) {
		if (own.words === mode.textEnv || own.all) return true;
	}
	return (own.text && mode.text) || (mode.codeBlock !== false && (own.codeBlock === mode.codeBlock || own.codeBlock === true)) || (own.code && mode.code);
}

/** Whether a snippet's macros let it run here: null if it names none. */
function included(snippet, context) {
	if (snippet.includedMacros.length) {
		const macro = context.scopes.find((scope) => scope.kind === "command");
		if (!macro || !taken(snippet.includedMacros, macro)) return false;
	}
	if (snippet.context.length && !snippet.context.some((test) => test({ ctx: context, view: view(context.page), node: null }))) return false;
	return snippet.includedMacros.length || snippet.context.length ? true : null;
}

/** As much of CodeMirror as snippets that are functions make use of. */
function view(page) {
	const doc = {
		toString: () => page.text, length: page.text.length, sliceString: (from, to) => page.text.slice(from, to),
		lineAt(at) {
			const line = page.line(at);
			return { ...line, number: page.text.slice(0, line.from).split("\n").length };
		},
	};
	const { from, to } = page.selection;
	return { state: { doc, sliceDoc: (from = 0, to = page.text.length) => page.text.slice(from, to), selection: { main: { from, to, head: to, anchor: from, empty: from === to } } } };
}

/** How far back from the caret a trigger is looked for. */
const REACH = 240;

/** Runs the first of `candidates` that the text before the caret, with `key`, sets off. */
function run(page, context, candidates, key) {
	const { from, to, text: selected } = page.selection;
	const start = Math.max(0, context.math ? context.math.outer.from : 0, to - REACH);
	const before = page.text.slice(start, to) + key;
	for (const snippet of candidates) {
		if (snippet.visual !== !!selected) continue;
		const inside = included(snippet, context);
		if (inside === false || !runsIn(snippet, context, inside === true)) continue;
		if (snippet.paths.length && !snippet.paths.some((test) => test({ path: page.path }))) continue;
		const captures = { match: [], groups: {} };
		let at = from, given = selected, end = to;
		if (snippet.visual) {
			captures.groups["${VISUAL}"] = captures.groups["${VISUAL_ORIGINAL}"] = selected;
		} else if (snippet.regex) {
			const match = snippet.trigger.exec(before);
			if (!match) continue;
			const after = snippet.after?.exec(page.text.slice(to, to + REACH));
			if (snippet.after && !after) continue;
			at = start + match.index;
			end = to + (after ? after[0].length : 0);
			captures.match = [...match.slice(1), ...(after?.slice(1) ?? [])];
			captures.groups = { ...match.groups, ...after?.groups };
			given = match;
		} else {
			if (!before.endsWith(snippet.trigger)) continue;
			if (snippet.after && !page.text.startsWith(snippet.after, to)) continue;
			at = start + before.length - snippet.trigger.length;
			end = to + (snippet.after?.length ?? 0);
			captures.match = [snippet.trigger];
			given = snippet.trigger;
		}
		if (excluded(snippet, context)) continue;
		if (snippet.word && !(WORD_DELIMITERS.includes(page.text.slice(Math.max(0, at - 1), at)) && WORD_DELIMITERS.includes(page.text.slice(to, to + 1)))) continue;
		const made = replacement(snippet, given, captures, page, { from, to });
		if (!made) continue;
		if (context.math && !context.math.display && propo.settings.trim) {
			made.insert = made.insert.trimEnd();
			for (const stop of made.stops) {
				stop.from = Math.min(stop.from, made.insert.length);
				stop.to = Math.min(stop.to, made.insert.length);
			}
		}
		if (snippet.visual && !made.stops.length) made.stops = [{ index: 0, from: 0, to: made.insert.length }];
		// Undo first gives back what was typed.
		if (key && snippet.automatic && snippet.keepsKey) {
			page.replace(to, to, key);
			page.undoStop();
			end += key.length;
		}
		const enlarges = ENLARGING.some((word) => made.insert.includes(word));
		expand(page, at, end, made);
		if (enlarges) enlarge(page);
		return true;
	}
	return false;
}

function excluded(snippet, context) {
	return context.scopes.some((scope) => scope.kind === "environment" ? snippet.excludedEnvironments.includes(scope.name) : scope.kind === "command" && taken(snippet.excludedMacros, scope));
}

function replacement(snippet, given, captures, page, range) {
	let made = snippet.replacement;
	if (typeof made === "function") {
		const api = { view: view(page), options: { captures }, range, triggerAfter: undefined };
		try { made = made(given, api); } catch (error) {
			// One that looks into Obsidian's editor can't: the snippet of ours by that name stands in.
			const own = ours.find((other) => other !== snippet && other.source.trigger === snippet.source.trigger && typeof other.replacement === "function");
			if (!own) { console.log(`The snippet ${snippet.source.trigger} failed: ${error.message}`); return null; }
			made = own.replacement(given, api);
		}
		if (typeof made === "string") return withStops(made);
	}
	if (Array.isArray(made)) return join(made, captures);
	if (typeof made !== "string") return null;
	if (snippet.visual) return withStops(made.replaceAll("${VISUAL}", () => captures.groups["${VISUAL}"]));
	if (snippet.regex) made = made.replace(/\[\[(\d+)\]\]/g, (whole, index) => Number(index) < captures.match.length ? captures.match[index] ?? "" : whole);
	return withStops(made);
}

// ---- The places a snippet leaves for the caret --------------------------------------------------

/** Those of the note last written in: groups of places in the order Tab goes through them. */
let trail = null;

/** Moves the places along with a change of the text. */
function shift(from, to, length) {
	if (!trail) return;
	const grown = length - (to - from);
	trail.groups.forEach((group, index) => {
		for (const stop of group) {
			if (index === trail.at && from >= stop.from && to <= stop.to) {
				stop.to += grown;
			} else if (stop.from >= to && !(index < trail.at && stop.from === to && from === to)) {
				stop.from += grown;
				stop.to += grown;
			} else if (stop.to > from) {
				stop.to = Math.max(stop.from, stop.to >= to ? stop.to + grown : from);
				stop.from = Math.min(stop.from, stop.to);
			}
		}
	});
}

function change(page, from, to, insert) {
	page.replace(from, to, insert);
	shift(from, to, insert.length);
	if (trail) trail.text = page.text;
}

/** Brings the places up to date with what was written since they were last looked at. */
function follow(page) {
	if (!trail) return;
	const now = page.text, was = trail.text;
	if (trail.note !== page.id) { trail = null; return; }
	if (now !== was) {
		const added = now.length - was.length;
		let from = page.caret - Math.max(added, 0), to = from + Math.max(-added, 0);
		if (from < 0 || now.slice(0, from) !== was.slice(0, from) || now.slice(from + Math.max(added, 0)) !== was.slice(to)) {
			// Not one thing written or deleted at the caret: find what the two have in common.
			let low = 0, high = Math.min(now.length, was.length);
			while (low < high) {
				const middle = (low + high + 1) >> 1;
				if (now.slice(low, middle) === was.slice(low, middle)) low = middle; else high = middle - 1;
			}
			from = low;
			let tail = 0;
			high = Math.min(now.length, was.length) - from;
			while (tail < high) {
				const middle = (tail + high + 1) >> 1;
				if (now.slice(now.length - middle) === was.slice(was.length - middle)) tail = middle; else high = middle - 1;
			}
			to = was.length - tail;
		}
		const all = trail.groups.flat();
		if (to > from && all.some((stop) => stop.from < to && stop.to > from && !(from >= stop.from && to <= stop.to))) { trail = null; return; }
		shift(from, to, to - from + added);
		trail.text = now;
	}
	const all = trail.groups.flat();
	const { from, to } = page.selection;
	if (from < Math.min(...all.map((stop) => stop.from)) || to > Math.max(...all.map((stop) => stop.to))) trail = null;
}

function expand(page, from, to, { insert, stops }) {
	change(page, from, to, insert);
	const indices = [...new Set(stops.map((stop) => stop.index))].sort((a, b) => a - b);
	const groups = indices.map((index) => stops.filter((stop) => stop.index === index).map((stop) => ({ from: from + stop.from, to: from + stop.to })));
	if (!groups.length) {
		page.select(from + insert.length);
		return;
	}
	// Those of the snippet it is written in come after its own.
	const rest = trail ? trail.groups.slice(trail.at + 1) : [];
	trail = { note: page.id, text: page.text, at: 0, groups: [...groups, ...rest] };
	page.select(groups[0][0].from, groups[0][0].to);
	if (trail.groups.length === 1 && groups[0].length === 1) trail = null;
}

function step(page, back) {
	if (!trail) return false;
	const { from, to } = page.selection;
	const group = trail.groups[trail.at];
	// What was written in one place of a group goes in its others.
	if (group.length > 1) {
		const own = group.find((stop) => stop.from <= from && to <= stop.to) ?? group[0];
		const words = page.text.slice(own.from, own.to);
		for (const stop of [...group].sort((a, b) => b.from - a.from)) {
			if (stop === own || page.text.slice(stop.from, stop.to) === words) continue;
			const place = { ...stop };
			page.replace(place.from, place.to, words);
			const grown = words.length - (place.to - place.from);
			for (const other of trail.groups.flat()) {
				if (other === stop) other.to += grown;
				else if (other.from >= place.to) { other.from += grown; other.to += grown; }
			}
		}
		trail.text = page.text;
	}
	const { from: at, to: end } = page.selection;
	let next = trail.at;
	do next += back ? -1 : 1; while (trail.groups[next] && trail.groups[next][0].from === at && trail.groups[next][0].to === end);
	const target = trail.groups[next];
	if (!target) {
		if (!back) trail = null;
		return false;
	}
	trail.at = next;
	page.select(target[0].from, target[0].to);
	if (next === trail.groups.length - 1 && target.length === 1) trail = null;
	return true;
}

// ---- Brackets -----------------------------------------------------------------------------------

/** The brackets of a formula in pairs, with how deep each is, and those that have no partner. */
function pairs(tex) {
	const found = [], alone = [], open = [];
	const tokens = tokenize(tex);
	tokens.forEach((token, index) => {
		const sized = SIZES.has(tokens[index - 1]?.text) ? tokens[index - 1] : null;
		// `\left` and `\right` go with any delimiter, `\left(` with `\right]` or `\right.` too.
		if (sized && DELIMITERS.has(token.text) && (sized.text === "\\left" || sized.text === "\\right")) {
			if (sized.text === "\\left") open.push({ token, key: "\\left", sized: true });
			else close(token, "\\left", true);
		} else if (token.text in PAIRS) {
			open.push({ token, key: token.text, sized: !!sized });
		} else if (token.text in OPENERS) {
			close(token, OPENERS[token.text], !!sized);
		}
	});
	function close(token, key, sized) {
		const at = open.findLastIndex((other) => other.key === key);
		// Braces and `\left` hold what is in them together.
		if (at < 0 || (key !== "{" && key !== "\\left" && open.slice(at + 1).some((other) => other.key === "{" || other.key === "\\left"))) {
			alone.push(token);
			return;
		}
		alone.push(...open.slice(at + 1).map((other) => other.token));
		found.push({ open: open[at].token, close: token, sized: open[at].sized || sized, depth: at });
		open.length = at;
	}
	alone.push(...open.map((other) => other.token));
	return { found, alone };
}

function enlarge(page) {
	const math = page.math;
	if (!propo.settings.enlarge || !math) return;
	const tex = page.text.slice(math.from, math.to);
	const edits = pairs(tex).found
		.filter(({ open, close, sized }) => !sized && open.text !== "{" && ENLARGING.some((word) => tex.slice(open.end, close.start).includes(word)))
		.flatMap(({ open, close }) => [{ ...open, insert: `\\left${open.text} ` }, { ...close, insert: ` \\right${close.text}` }]);
	for (const { start, end, insert } of edits.sort((a, b) => b.start - a.start)) change(page, math.from + start, math.from + end, insert);
}

/** Where the bracket that goes with the one at `at` is, or -1. */
function partner(text, at, open, close, backwards) {
	let depth = 0;
	for (let index = at; backwards ? index >= 0 : index < text.length; index += backwards ? -1 : 1) {
		if (text[index] === (backwards ? close : open)) depth++;
		else if (text[index] === (backwards ? open : close) && --depth === 0) return index;
	}
	return -1;
}

// ---- Keys --------------------------------------------------------------------------------------

function fraction(page, context) {
	const { math } = context;
	const { from, to } = page.selection;
	if (!context.strictly || context.scopes.some((scope) => scope.kind === "command" && (scope.name === "^" || scope.name === "pu"))) return false;
	let start = math.from;
	if (from !== to) {
		start = from;
	} else {
		// Back over what is not a space or a sign, and over whole brackets. The space after a Greek
		// letter is part of it.
		const line = page.text.slice(math.from, to).replace(SPACED, "$1#$2");
		for (let index = line.length - 1; index >= 0; index--) {
			const open = { ")": "(", "]": "[", "}": "{" }[line[index]];
			if (open) {
				index = partner(line, index, open, line[index], true);
				if (index < 0) return false;
			} else if (FRACTION_BREAKS.includes(line[index])) {
				start = math.from + index + 1;
				break;
			}
		}
	}
	if (start === to) return false;
	let over = page.text.slice(start, to);
	if (over[0] === "(" && partner(over, 0, "(", ")", false) === over.length - 1) over = over.slice(1, -1);
	const top = `${FRACTION}{${over}}`;
	if (from === to) {
		page.replace(to, to, "/");
		page.undoStop();
	}
	const stops = [{ index: 1, from: top.length + 1, to: top.length + 1 }, { index: 2, from: top.length + 2, to: top.length + 2 }];
	if (!over) stops.unshift({ index: 0, from: FRACTION.length + 1, to: FRACTION.length + 1 });
	expand(page, start, from === to ? to + 1 : to, { insert: `${top}{}`, stops });
	enlarge(page);
	return true;
}

/** The end of the first bracket after the caret that something before it opened. */
function leaving(rest) {
	const open = [];
	for (const { text, end } of tokenize(rest)) {
		if (CLOSING.has(text)) {
			if (!open.length) return end;
			open.pop();
		} else if (text in PAIRS && CLOSING.has(PAIRS[text])) {
			open.push(text);
		}
	}
	return -1;
}

function matrix(page, context, key, shift) {
	const scope = context.scopes.find((scope) => scope.kind !== "group");
	if (!context.strictly || !scope || !(scope.kind === "environment" ? MATRICES : MATRIX_MACROS).has(scope.name)) return false;
	const { from, to } = page.selection;
	const line = page.line();
	const several = page.text.slice(context.math.from, context.math.to).includes("\n") && envLines(page, context.math, scope);
	if (key === "Tab" && !shift) {
		if (propo.settings.tabout) {
			const end = leaving(page.text.slice(to, line.to));
			if (from === to && end >= 0) { page.select(to + end); return true; }
		}
		if (from !== to) return false;
		insert(page, " & ");
		return true;
	}
	if (key !== "Enter") return false;
	if (!shift) {
		const cells = /(\\begin\{[^}]*\}|\\\\|^[ \t>]*)((?:\s|&)+)/.exec(line.text)?.[2].trimStart() ?? "";
		insert(page, several ? ` \\\\\n${/^[ \t>]*/.exec(line.text)[0]}${cells}` : ` \\\\ ${cells}`);
		return true;
	}
	if (!several) {
		const end = page.text.indexOf(`\\end{${scope.name}}`, to);
		page.select(end < 0 ? context.math.outer.to : end + scope.name.length + 6);
		return true;
	}
	if (line.to >= page.text.length) return false;
	const next = page.line(line.to + 1);
	const end = /\\end\{([^}]*)\}/.exec(next.text);
	page.select(end && MATRICES.has(end[1]) ? next.from + end.index + end[0].length : next.to);
	return true;
}

/** Whether a matrix is written over several lines. */
function envLines(page, math, scope) {
	const from = math.from + scope.from;
	const end = page.text.indexOf(`\\end{${scope.name}}`, from);
	return page.text.slice(from, end < 0 ? math.to : end).includes("\n");
}

function insert(page, text) {
	const { from, to } = page.selection;
	change(page, from, to, text);
	page.select(from + text.length);
}

function tabout(page, context) {
	const { math } = context;
	const { from, to: caret } = page.selection;
	if (!math || from !== caret) return false;
	const tokens = tokenize(page.text.slice(math.from, math.to));
	for (let index = tokens.findIndex((token) => token.end > caret - math.from); index >= 0 && index < tokens.length; index++) {
		const token = tokens[index], before = tokens[index - 1]?.text;
		const closes = RIGHT.has(before) && DELIMITERS.has(token.text) || CLOSING.has(token.text) && !(LEFT.has(before) && DELIMITERS.has(token.text));
		const unfinished = RIGHT.has(token.text) && !DELIMITERS.has(tokens[index + 1]?.text);
		if (closes || unfinished) { page.select(math.from + token.end); return true; }
	}
	if (page.text.slice(caret, math.to).trim()) return false;
	if (!page.text.slice(math.outer.from, math.outer.to).includes("\n")) { page.select(math.outer.to); return true; }
	// Out of a block, onto the line after it.
	const own = page.line();
	const last = page.line(math.outer.to);
	const indent = /^\s*/.exec(page.line(math.outer.from).text)[0];
	if (last.to === page.text.length) page.replace(last.to, last.to, `\n${indent}`);
	page.select(page.line(last.to + 1).from + (last.to === page.text.length ? 0 : /^\s*/.exec(page.line(last.to + 1).text)[0].length));
	const trimmed = own.text.trimEnd();
	if (trimmed !== own.text && own.to < math.outer.to) page.replace(own.from + trimmed.length, own.to, "");
	return true;
}

function reverseTabout(page, context) {
	const { math } = context;
	const { from, to } = page.selection;
	if (!math || from !== to) return false;
	const tokens = tokenize(page.text.slice(math.from, to));
	for (let index = tokens.length - 1; index >= 0; index--) {
		if (!(tokens[index].text in PAIRS)) continue;
		const before = tokens[index - 1];
		page.select(math.from + (before && LEFT.has(before.text) ? before : tokens[index]).start);
		return true;
	}
	if (page.text.slice(math.from, to).trim()) return false;
	page.select(math.outer.from);
	return true;
}

propo.onKey((page, { key, shift }) => {
	const { settings } = propo;
	const letter = [...key].length === 1;
	if (!letter && key !== "Tab" && key !== "Enter" && key !== "Backspace") return false;
	follow(page);
	const context = new Context(page);
	const { from, to } = page.selection;
	if (key === "Backspace") {
		const { math } = context;
		if (!settings.dollars || from !== to || !math || math.fenced || math.from !== math.to || math.display) return false;
		page.replace(math.outer.from, math.outer.to, "");
		return true;
	}
	if (settings.snippets) {
		if (letter && run(page, context, snippets.filter((snippet) => snippet.automatic && !snippet.triggerKey), key)) return true;
		const asked = snippets.filter((snippet) => {
			if (snippet.visual) return letter ? key === (snippet.triggerKey || snippet.trigger) : key === snippet.triggerKey;
			return snippet.triggerKey ? snippet.triggerKey === key : !snippet.automatic && key === "Tab" && !shift;
		});
		if (run(page, context, asked, "")) return true;
	}
	if (key === "Tab" && step(page, shift)) return true;
	if (settings.fractions && key === "/" && fraction(page, context)) return true;
	if (settings.matrices && matrix(page, context, key, shift)) return true;
	if (settings.tabout) {
		if (key === "Tab") return shift ? reverseTabout(page, context) : tabout(page, context);
		if (")]}".includes(key) && context.math && from === to && page.text[to] === key) return tabout(page, context);
	}
	return false;
});

// ---- Looks and commands -------------------------------------------------------------------------

const COLORS = ["light-dark(#0b6bcb, #6cb6ff)", "light-dark(#9333c4, #d2a8ff)", "light-dark(#1a7f4b, #7ee2a8)"];
const WRONG = "light-dark(#d1242f, #ff7b72)";
const LIT = "light-dark(#00000018, #ffffff28)";

propo.highlight((page) => {
	const { math } = page;
	if (!propo.settings.brackets || !math) return [];
	const { found, alone } = pairs(page.text.slice(math.from, math.to));
	const at = page.caret - math.from;
	const beside = ({ start, end }) => at === start || at === end;
	const near = found.find(({ open, close }) => beside(open) || beside(close))
		?? found.filter(({ open, close }) => open.end <= at && at <= close.start).sort((a, b) => b.open.start - a.open.start)[0];
	const mark = (token, color, background) => ({ from: math.from + token.start, to: math.from + token.end, color, background });
	return [
		...found.flatMap((pair) => [pair.open, pair.close].map((token) => mark(token, COLORS[pair.depth % COLORS.length], pair === near ? LIT : undefined))),
		...alone.map((token) => mark(token, WRONG)),
	];
});

propo.preview((page) => {
	const { math } = page;
	if (!propo.settings.preview || !math || math.display) return null;
	const tex = page.text.slice(math.from, math.to).trim();
	return tex ? { from: math.outer.from, to: math.outer.to, tex, display: false } : null;
});

propo.addCommand({
	id: "box", name: "Box Current Equation",
	run(page) {
		const { math } = page;
		if (!math) return propo.notice("Put the caret in a formula first.");
		const tex = page.text.slice(math.from, math.to);
		const inner = tex.trim();
		if (!inner) return;
		const start = math.from + tex.indexOf(inner);
		page.replace(start + inner.length, start + inner.length, "}");
		page.replace(start, start, "\\boxed{");
	},
});
propo.addCommand({
	id: "select", name: "Select Current Equation",
	run(page) {
		const { math } = page;
		if (!math) return propo.notice("Put the caret in a formula first.");
		const tex = page.text.slice(math.from, math.to);
		const inner = tex.trim();
		const start = math.from + (inner ? tex.indexOf(inner) : 0);
		page.select(start, start + inner.length);
	},
});

load();
