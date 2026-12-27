// The Linter reads the note as lines, marks what must never be touched (properties, code,
// formulas, comments), hides links and inline code behind single private characters while the
// text rules run, and repeats the whole pass until nothing changes, so a second run is a no-op.

const PUA = /[\uE000-\uF8FF]/;
const QUOTE = /^(?: {0,3}>[ \t]?)+/;
const FENCE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(?=\S)/;
const EMPTY_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]*$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HTML = /^ {0,3}<(?:\/?[A-Za-z]|!--)/;
const DELIM = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const DEF = /^\[\^([^\]\s]+)\]:/;
const LOOSE = "\\w\\uE000-\\uF8FF";

// What the text rules must not see: escapes, code, links, formulas, prices, tags, markup.
const SPAN = new RegExp([
	"\\\\[!-/:-@\\[-`{-~]",
	"(`+)(?!`)[^\\n]*?(?<!`)\\1(?!`)",
	"!?\\[\\[[^\\]\\n]*\\]\\]",
	"!?\\[(?:[^\\[\\]\\n]|\\[[^\\[\\]\\n]*\\])*\\]\\((?:[^()\\n]|\\([^()\\n]*\\))*\\)",
	"\\[[^\\[\\]\\n]*\\]\\[[^\\[\\]\\n]*\\]",
	"<\\/?[A-Za-z!][^<>\\n]*>",
	"<[A-Za-z][A-Za-z0-9+.-]*:[^<>\\s]+>",
	"\\b(?:https?|ftp|file|obsidian):\\/\\/[^\\s<>]*",
	"\\bmailto:[^\\s<>]+",
	"\\bwww\\.[^\\s<>]+",
	"\\$\\$[^\\n]*?\\$\\$",
	"(?<![\\\\$\\w])\\$(?!\\s)[^$\\n]*?[^$\\s\\\\]\\$(?![\\d\\w])",
	"\\$\\S*",
	"%%[^\\n]*?%%",
	"\\[![^\\]\\n]*\\][+-]?",
	"(?<![\\p{L}\\p{N}&])#[\\p{L}\\p{N}_\\/-]*[\\p{L}_\\/-][\\p{L}\\p{N}_\\/-]*",
	"(?<=\\s)\\^[\\w-]+$",
].join("|"), "gu");

// Inline code or a formula that runs over a line break: those lines are left alone.
const MULTI = /(`+)(?!`)[^]*?(?<!`)\1(?!`)|\$\$[^]*?\$\$|(?<![\\$\w])\$(?!\s)[^$]*?[^$\s\\]\$(?![\d\w])/g;

const BOLD_STAR = new RegExp(`(?<![*_${LOOSE}])__(?![_\\s])([^_*\\n]+?)(?<![_\\s])__(?![*_${LOOSE}])`, "g");
const BOLD_UNDER = new RegExp(`(?<![*_${LOOSE}])\\*\\*(?![*\\s])([^*_\\n]+?)(?<![*\\s])\\*\\*(?![*_${LOOSE}])`, "g");
const ITALIC_STAR = new RegExp(`(?<![*_${LOOSE}])_(?![_\\s])([^_*\\n]+?)(?<![_\\s])_(?![*_${LOOSE}])`, "g");
const ITALIC_UNDER = new RegExp(`(?<![*_${LOOSE}])\\*(?![*\\s])([^*_\\n]+?)(?<![*\\s])\\*(?![*_${LOOSE}])`, "g");

const MINOR = new Set("a an and as at but by for from in nor of on or the to up via vs with".split(" "));

const MISSPELLED = {
	teh: "the", adn: "and", taht: "that", waht: "what", thsi: "this", wich: "which", becuase: "because",
	thier: "their", untill: "until", recieve: "receive", recieved: "received", reciept: "receipt",
	adress: "address", occured: "occurred", seperate: "separate", definately: "definitely",
	accomodate: "accommodate", acheive: "achieve", beleive: "believe", calender: "calendar",
	collegue: "colleague", comming: "coming", concious: "conscious", enviroment: "environment",
	existance: "existence", foriegn: "foreign", goverment: "government", independant: "independent",
	neccessary: "necessary", noticable: "noticeable", occassion: "occasion", persistant: "persistent",
	posession: "possession", prefered: "preferred", publically: "publicly", refered: "referred",
	relevent: "relevant", succesful: "successful", tommorow: "tomorrow", truely: "truly", wierd: "weird",
	writting: "writing", mispell: "misspell", begining: "beginning", freind: "friend", grammer: "grammar",
	harrass: "harass", knowlege: "knowledge", lenght: "length", libary: "library",
	maintainance: "maintenance", millenium: "millennium", ocurrence: "occurrence",
	parliment: "parliament", priviledge: "privilege", rythm: "rhythm", sucess: "success",
	supercede: "supersede", tendancy: "tendency", tounge: "tongue",
};
const EDGE = "[\\p{L}\\p{N}_\\uE000-\\uF8FF'\u2019-]";
const MISSPELLING = new RegExp(`(?<!${EDGE})(${Object.keys(MISSPELLED).join("|")})(?!${EDGE})`, "giu");

// ---- Reading the note -----------------------------------------------------------------------

function width(lead) {
	let total = 0;
	for (const c of lead) total += c === "\t" ? 4 : 1;
	return total;
}

function indentOf(text) {
	return width(/^[ \t]*/.exec(text)[0]);
}

function blankLine() {
	return { t: "", k: "blank", q: "", h: 0, blk: 0, type: "", lock: false, drop: false };
}

/** The note as lines, each marked with what it is: text, blank, table, or untouchable. */
function parse(text) {
	const raw = text.split("\n");
	const endsNL = raw.length > 1 && raw[raw.length - 1] === "";
	if (endsNL) raw.pop();
	const lines = raw.map((t) => ({ ...blankLine(), t, k: "text" }));
	const doc = { lines, endsNL, openEnd: false, yaml: -1 };
	let i = 0;
	let id = 0;
	if (/^---[ \t]*$/.test(raw[0])) {
		let j = 1;
		while (j < raw.length && !/^(?:---|\.\.\.)[ \t]*$/.test(raw[j])) j++;
		if (j < raw.length) {
			for (let n = 0; n <= j; n++) lines[n].k = "yaml";
			doc.yaml = j;
			i = j + 1;
		}
	}
	let fence = null;
	let math = null;
	let hold = null;
	let listy = false;
	let prevBlank = true;
	let prevIcode = false;
	for (; i < lines.length; i++) {
		const L = lines[i];
		const t = L.t;
		const wasBlank = prevBlank;
		const wasIcode = prevIcode;
		prevBlank = false;
		prevIcode = false;
		L.q = QUOTE.exec(t)?.[0] ?? "";
		const body = t.slice(L.q.length);
		const depth = L.q.split(">").length - 1;
		const top = L.q === "";
		if (fence) {
			if (depth >= fence.depth) {
				L.k = "code";
				L.blk = fence.blk;
				L.type = fence.blk ? "code" : "";
				if (fence.depth === 0) L.q = "";
				if (fence.close.test(body)) fence = null;
				continue;
			}
			fence = null;
		}
		if (math) {
			L.k = "math";
			L.blk = math.blk;
			L.type = math.blk ? "math" : "";
			if (math.depth === 0) L.q = "";
			if (body.includes("$$")) math = null;
			continue;
		}
		const blank = top && /^\s*$/.test(t);
		if (blank) L.k = "blank";
		if (hold) {
			L.lock = true;
			if (hold === "comment" ? t.includes("-->") : hold === "percent" ? /^\s*%%\s*$/.test(t) : blank) hold = null;
			prevBlank = blank;
			continue;
		}
		const f = FENCE.exec(body);
		if (f && !(f[2][0] === "`" && f[3].includes("`"))) {
			const blk = top && f[1] === "" ? ++id : 0;
			fence = { depth, blk, close: new RegExp(`^[ \\t]*${f[2][0]}{${f[2].length},}[ \\t]*$`) };
			L.k = "code";
			L.blk = blk;
			L.type = blk ? "code" : "";
			L.opener = { indent: f[1], mark: f[2], info: f[3].trim() };
			continue;
		}
		if (/^[ \t]*\$\$/.test(body)) {
			const blk = top ? ++id : 0;
			L.k = "math";
			L.blk = blk;
			L.type = blk ? "math" : "";
			if (body.split("$$").length === 2) math = { blk, depth };
			continue;
		}
		if (blank) {
			prevBlank = true;
			continue;
		}
		if (/^[ \t]*<!--/.test(body)) {
			L.lock = true;
			hold = t.includes("-->") ? "html" : "comment";
			continue;
		}
		if (/^\s*%%\s*$/.test(body)) {
			L.lock = true;
			hold = "percent";
			continue;
		}
		if (top && wasBlank && HTML.test(t)) {
			L.lock = true;
			hold = "html";
			continue;
		}
		if (top && !listy && indentOf(body) >= 4 && (wasBlank || wasIcode)) {
			L.k = "code";
			L.ic = true;
			prevIcode = true;
			continue;
		}
		if (top) {
			if (ITEM.test(body) || EMPTY_ITEM.test(body)) listy = true;
			else if (!/^[ \t]/.test(t)) listy = false;
		}
		if (top && /^#{1,6}(?:[ \t]|$)/.test(t)) L.h = /^#+/.exec(t)[0].length;
	}
	doc.openEnd = fence !== null || math !== null;
	// Blank lines between lines of indented code are code too.
	for (let n = 0; n < lines.length; n++) {
		if (lines[n].k !== "blank" || !lines[n - 1]?.ic) continue;
		let e = n;
		while (lines[e + 1]?.k === "blank") e++;
		if (lines[e + 1]?.ic) for (let c = n; c <= e; c++) lines[c].k = "code";
		n = e;
	}
	markTables(lines);
	markQuotes(lines);
	lockSpans(lines);
	return doc;
}

function markTables(lines) {
	const free = (L) => L && L.k === "text" && !L.lock && L.t.includes("|");
	for (let n = 1; n < lines.length; n++) {
		const D = lines[n];
		const H = lines[n - 1];
		if (!free(D) || !free(H) || H.q !== D.q || !DELIM.test(D.t.slice(D.q.length))) continue;
		let end = n;
		while (free(lines[end + 1]) && lines[end + 1].q === D.q) end++;
		const blk = !D.q && !/^[ \t]/.test(H.t) ? `t${n}` : 0;
		for (let r = n - 1; r <= end; r++) {
			lines[r].k = "table";
			lines[r].h = 0;
			lines[r].blk = blk;
			lines[r].type = blk ? "table" : "";
		}
		n = end;
	}
}

function markQuotes(lines) {
	let id = 0;
	let open = false;
	for (const L of lines) {
		const quoted = L.q[0] === ">";
		if (quoted && !open) id++;
		open = quoted;
		if (quoted) {
			L.blk = `q${id}`;
			L.type = "quote";
		}
	}
}

/** Lines that share inline code or a formula across a line break are locked. */
function lockSpans(lines) {
	for (let n = 0; n < lines.length; n++) {
		if (lines[n].k !== "text" || lines[n].lock) continue;
		let end = n;
		while (lines[end + 1]?.k === "text" && !lines[end + 1].lock) end++;
		if (end > n) {
			const part = lines.slice(n, end + 1);
			const joined = part.map((L) => L.t).join("\n");
			if (/[`$]/.test(joined)) {
				if (joined.length > 20000) part.forEach((L) => { L.lock = true; });
				else lockMatches(part, joined);
			}
		}
		n = end;
	}
}

function lockMatches(part, joined) {
	const starts = [];
	let at = 0;
	for (const L of part) {
		starts.push(at);
		at += L.t.length + 1;
	}
	const lineAt = (offset) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid] <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	};
	MULTI.lastIndex = 0;
	for (let m = MULTI.exec(joined); m; m = MULTI.exec(joined)) {
		if (!m[0].includes("\n")) continue;
		const last = lineAt(m.index + m[0].length - 1);
		for (let c = lineAt(m.index); c <= last; c++) part[c].lock = true;
	}
}

// ---- Hiding what the text rules must not see -------------------------------------------------

function mask(text) {
	if (PUA.test(text)) return null;
	const spans = [];
	let over = false;
	const hidden = text.replace(SPAN, (found) => {
		if (spans.length >= 6000) {
			over = true;
			return found;
		}
		spans.push(found);
		return String.fromCharCode(0xe000 + spans.length - 1);
	});
	return over ? null : { text: hidden, spans };
}

function restore(text, spans) {
	return text.replace(/[\uE000-\uF8FF]/g, (c) => spans[c.charCodeAt(0) - 0xe000]);
}

// ---- Text rules ----------------------------------------------------------------------------

const OPENING = /[\s([{<\u2014\u2013\u2018\u201c/-]/;

function curly(text) {
	let doubles = 0;
	let singles = 0;
	return text.replace(/["']/g, (c, i) => {
		const p = text[i - 1] ?? "";
		const n = text[i + 1] ?? "";
		const double = c === '"';
		const close = double ? "\u201d" : "\u2019";
		if (/\d/.test(p)) {
			if ((double ? doubles : singles) <= 0) return c;
			if (double) doubles--;
			else singles--;
			return close;
		}
		if (!double && (/\p{L}/u.test(p) || /\d/.test(n))) return close;
		if ((p === "" || OPENING.test(p)) && n !== "" && /\S/.test(n)) {
			if (double) doubles++;
			else singles++;
			return double ? "\u201c" : "\u2018";
		}
		if (p === "" || /\s/.test(p)) return c;
		if (double) doubles = Math.max(0, doubles - 1);
		else singles = Math.max(0, singles - 1);
		return close;
	});
}

function straight(text) {
	return text.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
}

function misspellings(text) {
	return text.replace(MISSPELLING, (word) => {
		const right = MISSPELLED[word.toLowerCase()];
		if (word.length > 1 && word === word.toUpperCase()) return right.toUpperCase();
		return word[0] === word[0].toUpperCase() ? right[0].toUpperCase() + right.slice(1) : right;
	});
}

function capital(word) {
	const upper = word[0].toUpperCase();
	return /^\p{Ll}$/u.test(word[0]) && upper.length === 1 ? upper + word.slice(1) : word;
}

function titleCase(text) {
	const token = /[\p{L}\p{N}\p{M}'\u2019\uE000-\uF8FF]+(?:-[\p{L}\p{N}\p{M}'\u2019\uE000-\uF8FF]+)*/gu;
	const found = [...text.matchAll(token)];
	let out = "";
	let at = 0;
	found.forEach((m, n) => {
		const edge = n === 0 || n === found.length - 1 || /:\s*$/.test(text.slice(0, m.index));
		const parts = m[0].split("-").map((part, k) => {
			if (!/^\p{Ll}[\p{Ll}\p{M}'\u2019]*$/u.test(part)) return part;
			return (k === 0 && edge) || !MINOR.has(part) ? capital(part) : part;
		});
		out += text.slice(at, m.index) + parts.join("-");
		at = m.index + m[0].length;
	});
	return out + text.slice(at);
}

function firstLetter(text) {
	const at = /^[^\p{L}\p{N}\uE000-\uF8FF]*/u.exec(text)[0].length;
	return text[at] ? text.slice(0, at) + capital(text[at]) + text.slice(at + 1) : text;
}

/** Applies the text rules to what follows a heading's hashes or a list's bullet. */
function polish(rest, s, heading) {
	const masked = mask(rest);
	if (!masked) return rest;
	let m = masked.text;
	if (s.ellipsis) m = m.replace(/(?<!\.)\.{3}(?!\.)/g, "\u2026");
	if (s.doublespaces) m = m.replace(/(?<=\S) {2,}(?=\S)/g, " ");
	if (s.quotes === "curly") m = curly(m);
	else if (s.quotes === "straight") m = straight(m);
	if (s.boldstyle === "asterisks") m = m.replace(BOLD_STAR, "**$1**");
	else if (s.boldstyle === "underscores") m = m.replace(BOLD_UNDER, "__$1__");
	if (s.italicstyle === "asterisks") m = m.replace(ITALIC_STAR, "*$1*");
	else if (s.italicstyle === "underscores") m = m.replace(ITALIC_UNDER, "_$1_");
	if (s.misspellings) m = misspellings(m);
	if (heading) {
		if (s.headingpunct && !/\.\.$/.test(m)) {
			const cut = m.replace(/[\s.,;:!\u3002\uff0c\uff1b\uff1a\uff01]+$/, "");
			if (cut) m = cut;
		}
		if (s.headingcaps === "title case") m = titleCase(m);
		else if (s.headingcaps === "first letter") m = firstLetter(m);
	}
	return restore(m, masked.spans);
}

function fixLine(L, s) {
	const t = L.t;
	if (L.k !== "text" || L.lock || PUA.test(t)) return t;
	const body = t.slice(L.q.length);
	if (HR.test(body)) return t;
	let lead = "";
	let marker = "";
	let gap = "";
	let head = "";
	let rest = body;
	let m = /^( {0,3}#{1,6})([ \t]+)/.exec(body);
	if (m) {
		head = m[0];
		rest = body.slice(head.length);
	} else if ((m = ITEM.exec(body))) {
		[, lead, marker, gap] = m;
		rest = body.slice(m[0].length);
		if (s.bulletstyle !== "keep" && /^[-*+]$/.test(marker)) marker = s.bulletstyle;
		if (s.bulletspace && /^ {2,4}$/.test(gap)) gap = " ";
	}
	return L.q + lead + marker + gap + head + polish(rest, s, head !== "");
}

// ---- Structure rules -----------------------------------------------------------------------

function steps(lines, inside, ctx) {
	let prev = 0;
	lines.forEach((L, i) => {
		if (!L.h || L.k !== "text" || L.lock) return;
		if (prev && L.h > prev + 1 && inside(i)) {
			L.t = "#".repeat(prev + 1) + L.t.slice(L.h);
			L.h = prev + 1;
			ctx.count++;
		}
		prev = L.h;
	});
}

function renumber(lines, inside, ctx) {
	let stack = [];
	let key = "";
	lines.forEach((L, i) => {
		if (L.k !== "text" || L.lock) return;
		const flat = L.q.replace(/[ \t]/g, "");
		if (flat !== key) {
			stack = [];
			key = flat;
		}
		const body = L.t.slice(L.q.length);
		if (!/\S/.test(body)) return;
		const m = /^([ \t]*)(?:(\d{1,9})([.)])|([-*+]))([ \t]+)(?=\S)/.exec(body);
		const w = indentOf(body);
		if (!m) {
			while (stack.length && w < stack[stack.length - 1].content) stack.pop();
			return;
		}
		const num = m[2] !== undefined;
		const type = num ? m[3] : m[4];
		while (stack.length && stack[stack.length - 1].indent > w) stack.pop();
		let e = stack[stack.length - 1];
		if (e && w < e.content && (e.type !== type || e.num !== num)) {
			stack.pop();
			e = null;
		} else if (!(e && w < e.content)) e = null;
		if (!e) {
			e = { indent: w, content: 0, type, num, count: 0, start: 0, same: false };
			stack.push(e);
		}
		let digits = m[2];
		if (num) {
			const n = Number(m[2]);
			if (e.count === 0) e.start = n;
			else if (e.count === 1) e.same = n === e.start;
			const target = e.count === 0 ? n : e.same ? e.start : e.start + e.count;
			e.count++;
			if (target !== n && inside(i)) {
				digits = String(target);
				L.t = L.q + m[1] + digits + m[3] + m[5] + body.slice(m[0].length);
				ctx.count++;
			}
		}
		e.content = w + (num ? digits.length + 1 : 1) + m[5].length;
	});
}

/** Whether a blank line has to go between two neighbouring lines. */
function need(a, b) {
	if (a.lock || b.lock || a.k === "blank" || b.k === "blank") return false;
	if (a.blk && a.blk === b.blk) return false;
	if (a.h || b.h || b.blk) return true;
	if (!a.blk) return false;
	if (a.type === "code" || a.type === "math") return true;
	return b.k === "text" && b.q === "" && ITEM.test(b.t);
}

function emptyBullet(lines, i) {
	const L = lines[i];
	if (L.k !== "text" || L.lock) return false;
	const body = L.t.slice(L.q.length);
	if (!EMPTY_ITEM.test(body)) return false;
	const p = lines[i - 1];
	if (p && p.k === "text") {
		const before = p.t.slice(p.q.length);
		if (!ITEM.test(before) && !EMPTY_ITEM.test(before)) return false;
	}
	const n = lines[i + 1];
	if (n && n.k === "text") {
		const after = n.t.slice(n.q.length);
		if (/\S/.test(after) && indentOf(after) > indentOf(body)) return false;
	}
	return true;
}

// ---- Footnotes -----------------------------------------------------------------------------

const BLANKED = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|\\./g;

function noteRefs(t) {
	const blanked = t.replace(BLANKED, (m) => " ".repeat(m.length));
	return [...blanked.matchAll(/\[\^([^\]\s]+)\]/g)].map((m) => ({ id: m[1], from: m.index + 2, to: m.index + 2 + m[1].length }));
}

function scanNotes(lines) {
	const ok = (L) => L.k === "text" && !L.lock;
	const defs = [];
	const inDef = new Set();
	let unsafe = false;
	for (let i = 0; i < lines.length; i++) {
		const L = lines[i];
		const m = ok(L) && L.q === "" ? DEF.exec(L.t) : null;
		if (!m) continue;
		let end = i;
		let gapped = false;
		for (let j = i + 1; j < lines.length; j++) {
			const N = lines[j];
			const indented = /^(?: {2,}|\t)/.test(N.t);
			if (N.k === "blank" && !N.lock) {
				gapped = true;
				continue;
			}
			if (!ok(N) || N.q !== "") {
				if (indented) unsafe = true;
				break;
			}
			if (gapped && !indented) break;
			if (!indented && (DEF.test(N.t) || N.h || ITEM.test(N.t))) break;
			end = j;
			gapped = false;
		}
		defs.push({ id: m[1], start: i, end });
		for (let c = i; c <= end; c++) inDef.add(c);
		i = end;
	}
	if (new Set(defs.map((d) => d.id)).size !== defs.length) unsafe = true;
	const order = [];
	lines.forEach((L, i) => {
		if (!ok(L) || inDef.has(i)) return;
		for (const r of noteRefs(L.t)) if (!order.includes(r.id)) order.push(r.id);
	});
	return { defs, order, unsafe, inDef };
}

function footnotes(doc, s, ctx) {
	const lines = doc.lines;
	if (s.footnoteorder) {
		const found = scanNotes(lines);
		const map = new Map();
		let n = 1;
		const take = (id) => {
			if (/^\d+$/.test(id) && !map.has(id)) map.set(id, String(n++));
		};
		found.order.forEach(take);
		found.defs.forEach((d) => take(d.id));
		for (const L of lines) if (L.k === "text" && !L.lock) noteRefs(L.t).forEach((r) => take(r.id));
		for (const L of lines) {
			if (L.k !== "text" || L.lock) continue;
			let t = L.t;
			for (const r of noteRefs(t).reverse()) {
				const to = map.get(r.id);
				if (to !== undefined && to !== r.id) t = t.slice(0, r.from) + to + t.slice(r.to);
			}
			if (t !== L.t) {
				L.t = t;
				ctx.count++;
			}
		}
	}
	if (!s.footnotebottom || doc.openEnd) return;
	const { defs, order, unsafe, inDef } = scanNotes(lines);
	if (unsafe || !defs.length) return;
	const rank = new Map(order.map((id, i) => [id, i]));
	const sorted = defs
		.map((d, i) => ({ d, k: rank.has(d.id) ? rank.get(d.id) : order.length + i }))
		.sort((a, b) => a.k - b.k)
		.map((x) => x.d);
	const body = [];
	let skipped = false;
	lines.forEach((L, i) => {
		if (inDef.has(i)) {
			skipped = true;
			return;
		}
		const last = body[body.length - 1];
		if (skipped && L.k === "blank" && !L.lock && (!last || last.k === "blank")) return;
		skipped = false;
		body.push(L);
	});
	while (body.length && body[body.length - 1].k === "blank" && !body[body.length - 1].lock) body.pop();
	const next = [...body, ...(body.length ? [blankLine()] : []), ...sorted.flatMap((d) => lines.slice(d.start, d.end + 1))];
	if (next.map((L) => L.t).join("\n") === lines.map((L) => L.t).join("\n")) return;
	lines.splice(0, lines.length, ...next);
	ctx.count++;
}

// ---- Properties ----------------------------------------------------------------------------

function tidyTags(values) {
	const seen = new Set();
	const unique = values.filter((v) => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
	return unique.sort((a, b) => {
		const x = a.toLowerCase();
		const y = b.toLowerCase();
		return x < y ? -1 : x > y ? 1 : 0;
	});
}

function properties(doc, s, ctx) {
	const end = doc.yaml;
	if (end < 0) return;
	const lines = doc.lines;
	const scalar = lines.slice(1, end).some((L) => /:\s*[|>][-+\d]*\s*$/.test(L.t));
	if (s.propblank && !scalar) {
		for (let i = 1; i < end; i++) {
			if (/^\s*$/.test(lines[i].t)) {
				lines[i].drop = true;
				ctx.count++;
			}
		}
	}
	if (!s.tags) return;
	for (let i = 1; i < end; i++) {
		const t = lines[i].t;
		const inline = /^tags:([ \t]*)\[(.*)\][ \t]*$/.exec(t) || /^tags:[ \t]+([^[\]{}|>&*#'"-][^[\]{}'"#]*,[^[\]{}'"#]*)$/.exec(t);
		if (inline) {
			const wrapped = t.includes("[");
			const values = (wrapped ? inline[2] : inline[1]).split(",").map((v) => v.trim()).filter(Boolean);
			const next = tidyTags(values);
			if (next.join("\u0000") !== values.join("\u0000")) {
				lines[i].t = wrapped ? `tags:${inline[1]}[${next.join(", ")}]` : `tags: ${next.join(", ")}`;
				ctx.count++;
			}
			continue;
		}
		if (!/^tags:[ \t]*$/.test(t)) continue;
		let last = i;
		while (last + 1 < end && /^[ \t]*-[ \t]+\S/.test(lines[last + 1].t)) last++;
		if (last === i) continue;
		const items = lines.slice(i + 1, last + 1);
		const values = items.map((L) => L.t.replace(/^[ \t]*-[ \t]+/, "").trim());
		if (values.some((v) => /\s#|^[[{&*|>!]/.test(v))) continue;
		const next = tidyTags(values);
		if (next.join("\u0000") === values.join("\u0000")) continue;
		const prefix = /^[ \t]*-[ \t]+/.exec(items[0].t)[0];
		items.forEach((L, n) => {
			if (n < next.length) L.t = prefix + next[n];
			else L.drop = true;
		});
		ctx.count++;
	}
}

// ---- One pass and the loop around it -------------------------------------------------------

function trimEnds(lines, inside, s, ctx) {
	lines.forEach((L, i) => {
		if (!s.trailing || !inside(i) || L.lock || !["text", "blank", "table"].includes(L.k)) return;
		const trimmed = L.t.replace(/[ \t]+$/, "");
		if (trimmed === L.t) return;
		const N = lines[i + 1];
		const keep = s.keeptwo && L.k === "text" && !L.h && / {2,}$/.test(L.t) && /\S/.test(L.t.slice(L.q.length)) && N && N.k === "text" && !N.lock;
		const next = keep ? `${trimmed}  ` : trimmed;
		if (next === L.t) return;
		L.t = next;
		ctx.count++;
	});
}

function pass(text, s, range) {
	const doc = parse(text);
	const ctx = { count: 0 };
	const inside = range ? (i) => i >= range.from && i <= range.to : () => true;
	if (!range) {
		footnotes(doc, s, ctx);
		properties(doc, s, ctx);
	}
	const lines = doc.lines;
	const language = s.codelanguage.trim();
	lines.forEach((L, i) => {
		if (!inside(i)) return;
		const next = fixLine(L, s);
		if (next !== L.t) {
			L.t = next;
			ctx.count++;
		}
		if (s.codelang && language && L.opener && L.opener.info === "") {
			L.t = L.q + L.opener.indent + L.opener.mark + language;
			ctx.count++;
		}
	});
	if (s.headingsteps) steps(lines, inside, ctx);
	if (s.numbered) renumber(lines, inside, ctx);
	trimEnds(lines, inside, s, ctx);
	const out = [];
	lines.forEach((L, i) => {
		if (L.drop) return;
		if (inside(i) && s.emptybullets && emptyBullet(lines, i)) {
			ctx.count++;
			return;
		}
		const prev = out[out.length - 1];
		if (L.k === "blank" && !L.lock) {
			if (s.oneblank && inside(i) && prev && prev.k === "blank" && !prev.lock) {
				ctx.count++;
				return;
			}
			out.push(L);
			return;
		}
		if (s.blank && prev && (inside(i) || inside(i - 1)) && need(prev, L)) {
			out.push(blankLine());
			ctx.count++;
		}
		out.push(L);
	});
	let endsNL = doc.endsNL;
	if (!range && s.endline && !doc.openEnd) {
		while (out.length && out[out.length - 1].k === "blank" && !out[out.length - 1].lock) {
			out.pop();
			ctx.count++;
		}
		endsNL = out.length > 0;
		if (endsNL && !doc.endsNL) ctx.count++;
	}
	return { text: out.map((L) => L.t).join("\n") + (endsNL ? "\n" : ""), count: ctx.count, delta: out.length - lines.length };
}

/** Cleans up `text` until nothing more changes. `range` is the lines to touch, or null for all. */
function lint(text, s, range) {
	if (!/\S/.test(text)) return { text, count: 0 };
	let count = 0;
	const rule = range ? { ...range } : null;
	for (let round = 0; round < 6; round++) {
		const r = pass(text, s, rule);
		if (r.text === text) break;
		text = r.text;
		count += r.count;
		if (rule) rule.to += r.delta;
	}
	return { text, count };
}

// ---- Commands ------------------------------------------------------------------------------

/** Replaces only what differs, so one Undo takes it all back. */
function write(editor, next) {
	const old = editor.text;
	const max = Math.min(old.length, next.length);
	let a = 0;
	while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
	let b = 0;
	while (b < max - a && old.charCodeAt(old.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
	if (a > 0 && /[\ud800-\udbff]/.test(old[a - 1])) a--;
	if (b > 0 && /[\udc00-\udfff]/.test(old[old.length - b])) b--;
	editor.replace(a, old.length - b, next.slice(a, next.length - b));
	return { a, b, old, next };
}

/** Where a place in the old text lands in the new one. */
function carry({ a, b, old, next }, at) {
	if (at <= a) return at;
	// At the end of the last line it stays there, before the line break the note was given.
	if (at === old.length && !old.endsWith("\n") && next.endsWith("\n")) return next.length - 1;
	if (at >= old.length - b) return at + next.length - old.length;
	let seen = 0;
	let last = a - 1;
	for (let i = a; i < at; i++) {
		if (!/\s/.test(old[i])) {
			seen++;
			last = i;
		}
	}
	const trail = old.slice(last + 1, at);
	let p = a;
	for (; p < next.length - b && seen > 0; p++) if (!/\s/.test(next[p])) seen--;
	for (let j = 0; j < trail.length && next[p] === trail[j]; j++) p++;
	return Math.min(p, next.length - b);
}

function finish(editor, result, from, to) {
	if (result.text === editor.text) {
		propo.notice("Nothing to clean up.");
		return;
	}
	const made = write(editor, result.text);
	editor.select(carry(made, from), carry(made, to));
	propo.notice(`Made ${result.count} ${result.count === 1 ? "change" : "changes"}.`);
}

propo.addCommand({
	id: "clean", name: "Clean Up Note", key: "mod+alt+l",
	run(editor) {
		const { from, to } = editor.selection;
		finish(editor, lint(editor.text, propo.settings, null), from, to);
	},
});

propo.addCommand({
	id: "clean-selection", name: "Clean Up Selection",
	run(editor) {
		const { from, to } = editor.selection;
		if (from === to) return propo.notice("Select some text first.");
		const text = editor.text;
		const first = text.slice(0, from).split("\n").length - 1;
		const last = text.slice(0, to > from && text[to - 1] === "\n" ? to - 1 : to).split("\n").length - 1;
		finish(editor, lint(text, propo.settings, { from: first, to: last }), from, to);
	},
});
