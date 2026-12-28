// Templates kept in one file, each under a heading of its own, run in the engine of this plugin.
// A template has `{{date}}`-style fields, `<% expression %>` and `<%* script %>`, and `tp` to work with.

const MARK = "\uE000";
const MARK_END = "\uE001";
const CURSORS = /\uE000(\d+)\uE001/g;
const TOKEN = /<%([-_]?)(\*?)([\s\S]*?)([-_]?)%>|\{\{([^{}\n]*)\}\}/g;
const FIELD = /^\s*(date|time)\s*(?:([+-]\d+)([dwmy])?)?\s*(?::(.*))?$/i;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Days since 1970-01-01, so that none of this depends on a time zone.
function days(year, mon, day) {
	const y = mon <= 2 ? year - 1 : year;
	const era = Math.floor(y / 400);
	const yoe = y - era * 400;
	const doy = Math.floor((153 * (mon + (mon > 2 ? -3 : 9)) + 2) / 5) + day - 1;
	return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}

function civil(z) {
	z += 719468;
	const era = Math.floor(z / 146097);
	const doe = z - era * 146097;
	const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
	const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
	const mp = Math.floor((5 * doy + 2) / 153);
	const mon = mp < 10 ? mp + 3 : mp - 9;
	return { y: yoe + era * 400 + (mon <= 2 ? 1 : 0), m: mon, d: doy - Math.floor((153 * mp + 2) / 5) + 1 };
}

function monthLength(year, mon) {
	return days(mon === 12 ? year + 1 : year, mon === 12 ? 1 : mon + 1, 1) - days(year, mon, 1);
}

/** Sunday is 0. */
function sunday(z) {
	return (((z + 4) % 7) + 7) % 7;
}

function addMonths(z, count) {
	const { y, m, d } = civil(z);
	const total = y * 12 + (m - 1) + count;
	const year = Math.floor(total / 12);
	const mon = total - year * 12 + 1;
	return days(year, mon, Math.min(d, monthLength(year, mon)));
}

const TOKENS = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|Do|DD|D|HH|H|hh|h|mm|m|ss|s|A|a/g;

function two(number) {
	return String(number).padStart(2, "0");
}

function ordinal(number) {
	const last = number % 100;
	const suffix = last >= 11 && last <= 13 ? "th" : ["th", "st", "nd", "rd"][number % 10 < 4 ? number % 10 : 0];
	return number + suffix;
}

/** A day written by a format such as `YYYY-MM-DD`; `[text]` is kept as it is. */
function format(z, clock, pattern) {
	const { y, m, d } = civil(z);
	const hour12 = clock.h % 12 || 12;
	const day = DAYS[sunday(z)];
	const values = {
		YYYY: String(y), YY: two(y % 100), MMMM: MONTHS[m - 1], MMM: MONTHS[m - 1].slice(0, 3), MM: two(m), M: String(m),
		dddd: day, ddd: day.slice(0, 3), Do: ordinal(d), DD: two(d), D: String(d),
		HH: two(clock.h), H: String(clock.h), hh: two(hour12), h: String(hour12), mm: two(clock.m), m: String(clock.m),
		ss: two(clock.s), s: String(clock.s), A: clock.h < 12 ? "AM" : "PM", a: clock.h < 12 ? "am" : "pm",
	};
	return pattern.replace(TOKENS, (token, kept) => kept ?? values[token]);
}

/** The day, and time, that text written in `pattern` stands for. */
function read(text, pattern) {
	const fields = [];
	let source = "";
	let at = 0;
	for (const found of pattern.matchAll(TOKENS)) {
		source += pattern.slice(at, found.index).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		at = found.index + found[0].length;
		if (found[1] !== undefined) source += found[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		else if (found[0] === "MMMM" || found[0] === "MMM" || found[0] === "dddd" || found[0] === "ddd") {
			source += "([A-Za-z]+)";
			fields.push(found[0]);
		} else if (found[0] === "A" || found[0] === "a") {
			source += "([AaPp][Mm])";
			fields.push("A");
		} else {
			source += found[0].length === 4 ? "(\\d{4})" : found[0].length === 2 && found[0] !== "Do" ? "(\\d{2})" : "(\\d{1,2})(?:st|nd|rd|th)?";
			fields.push(found[0] === "Do" ? "D" : found[0]);
		}
	}
	source += pattern.slice(at).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = new RegExp(`^${source}$`).exec(text.trim());
	if (!match) throw new Error(`"${text}" is not a date written as ${pattern}`);
	const when = { y: 1970, m: 1, d: 1, h: 0, min: 0, s: 0, pm: null };
	fields.forEach((field, index) => {
		const value = match[index + 1];
		if (field === "YYYY") when.y = Number(value);
		else if (field === "YY") when.y = 2000 + Number(value);
		else if (field === "MMMM" || field === "MMM") {
			const month = MONTHS.findIndex((name) => name.toLowerCase().startsWith(value.toLowerCase().slice(0, 3)));
			if (month < 0) throw new Error(`"${value}" is not a month`);
			when.m = month + 1;
		} else if (field === "MM" || field === "M") when.m = Number(value);
		else if (field === "DD" || field === "D") when.d = Number(value);
		else if (field === "HH" || field === "H" || field === "hh" || field === "h") when.h = Number(value);
		else if (field === "mm" || field === "m") when.min = Number(value);
		else if (field === "ss" || field === "s") when.s = Number(value);
		else if (field === "A") when.pm = value.toLowerCase() === "pm";
	});
	if (when.pm !== null) when.h = (when.h % 12) + (when.pm ? 12 : 0);
	if (when.m < 1 || when.m > 12 || when.d < 1 || when.d > monthLength(when.y, when.m)) throw new Error(`"${text}" is not a date`);
	return { z: days(when.y, when.m, when.d), clock: { h: when.h, m: when.min, s: when.s } };
}

function now() {
	const date = new Date();
	return {
		z: days(date.getFullYear(), date.getMonth() + 1, date.getDate()),
		clock: { h: date.getHours(), m: date.getMinutes(), s: date.getSeconds() },
	};
}

const DURATION = /^([+-])?P(?:(-?\d+)Y)?(?:(-?\d+)M)?(?:(-?\d+)W)?(?:(-?\d+)D)?$/;

/** A day moved by a number of days, or by a length of time such as `P1M` or `-P2W`. */
function moved(z, offset) {
	if (offset === undefined || offset === null || offset === "") return z;
	if (typeof offset === "number") return z + offset;
	const found = DURATION.exec(String(offset).trim());
	if (!found) {
		const number = Number(offset);
		if (Number.isFinite(number)) return z + number;
		throw new Error(`"${offset}" is not a number of days or a length of time such as P1D`);
	}
	const sign = found[1] === "-" ? -1 : 1;
	const [years, months, weeks, daysCount] = [2, 3, 4, 5].map((index) => sign * Number(found[index] ?? 0));
	return addMonths(z, years * 12 + months) + weeks * 7 + daysCount;
}

/** What `tp.date` works from: today and the time now, or the day given as a reference. */
function based(reference, referenceFormat) {
	if (reference === undefined || reference === null || reference === "") return now();
	return read(String(reference), referenceFormat || "YYYY-MM-DD");
}

// The properties at the top of the note, as far as plain `key: value`, lists and `[a, b]` go.
function scalar(text) {
	const value = text.trim();
	if (/^(["']).*\1$/.test(value) && value.length > 1) return value.slice(1, -1);
	if (value === "true") return true;
	if (value === "false") return false;
	if (value === "" || value === "null" || value === "~") return null;
	if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
	return value;
}

function properties(text) {
	const result = {};
	if (!text.startsWith("---\n")) return { result, end: 0 };
	const close = text.indexOf("\n---", 3);
	if (close < 0) return { result, end: 0 };
	let key = null;
	for (const line of text.slice(4, close + 1).split("\n")) {
		const item = /^\s+-\s+(.*)$/.exec(line);
		if (item && key !== null) {
			if (!Array.isArray(result[key])) result[key] = [];
			result[key].push(scalar(item[1]));
			continue;
		}
		const pair = /^([^\s:#][^:]*):(?:\s+(.*))?$/.exec(line);
		if (!pair) continue;
		key = pair[1].trim();
		const value = pair[2] ?? "";
		result[key] = value.startsWith("[") && value.endsWith("]")
			? value.slice(1, -1).split(",").map((part) => part.trim()).filter(Boolean).map(scalar)
			: scalar(value);
	}
	const end = text.indexOf("\n", close + 1);
	return { result, end: end < 0 ? text.length : end + 1 };
}

// One for every line: outside the Mac, making it takes longer than looking through a line with it.
const TAG = /(?:^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

function tagsOf(text) {
	const { result, end } = properties(text);
	const found = new Set();
	const listed = result.tags ?? result.tag ?? [];
	for (const tag of Array.isArray(listed) ? listed : String(listed).split(/[\s,]+/)) {
		if (tag) found.add(`#${String(tag).replace(/^#/, "")}`);
	}
	let fence = false;
	for (const line of text.slice(end).split("\n")) {
		if (/^[ \t>]*(```|~~~)/.test(line)) fence = !fence;
		if (fence) continue;
		if (!line.includes("#")) continue;
		const words = line.replace(/`[^`]*`/g, "");
		TAG.lastIndex = 0;
		for (let tag = TAG.exec(words); tag; tag = TAG.exec(words)) found.add(`#${tag[1]}`);
	}
	return [...found];
}

/** What a template can use, named `tp`. */
function makeTp(editor) {
	const title = editor.path.split("/").pop().replace(/\.[^.]*$/, "");
	const date = (format_, offset, reference, referenceFormat) => {
		const base = based(reference, referenceFormat);
		return format(moved(base.z, offset), base.clock, format_ ?? "YYYY-MM-DD");
	};
	const path = editor.path;
	const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
	return {
		date: {
			now: date,
			tomorrow: (format_) => date(format_, 1),
			yesterday: (format_) => date(format_, -1),
			weekday(format_, weekday, reference, referenceFormat) {
				const base = based(reference, referenceFormat);
				return format(base.z - sunday(base.z) + Number(weekday), base.clock, format_ ?? "YYYY-MM-DD");
			},
		},
		file: {
			title,
			name: path.split("/").pop(),
			extension: path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : "",
			path: () => path,
			folder: (relative) => (relative ? folder : folder.split("/").pop()),
			selection: () => editor.selection.text,
			content: editor.text,
			tags: tagsOf(editor.text),
			cursor: (number = 1) => `${MARK}${Math.max(1, Math.trunc(Number(number)) || 1)}${MARK_END}`,
		},
		frontmatter: properties(editor.text).result,
	};
}

/** The text of a `{{field}}`, or null for one that is not a field. */
function field(name, editor, settings) {
	const found = FIELD.exec(name);
	if (found) {
		const [, kind, shift, unit, pattern] = found;
		const base = now();
		const z = shift ? moved(base.z, unit ? `${shift[0] === "-" ? "-" : ""}P${Math.abs(Number(shift))}${unit.toUpperCase()}` : Number(shift)) : base.z;
		const fallback = kind.toLowerCase() === "date" ? settings.dateFormat : settings.timeFormat;
		return format(z, base.clock, pattern ?? (fallback || (kind.toLowerCase() === "date" ? "YYYY-MM-DD" : "HH:mm")));
	}
	switch (name.trim().toLowerCase()) {
		case "title": return editor.path.split("/").pop().replace(/\.[^.]*$/, "");
		case "selection": return editor.selection.text;
		case "cursor": return `${MARK}1${MARK_END}`;
		default: return null;
	}
}

/** The template as the body of a function: text is appended to `tR`, scripts run as they are. */
function compile(body, editor, settings) {
	let code = "";
	let text = "";
	let at = 0;
	const flush = () => {
		if (text) code += `tR += ${JSON.stringify(text)};\n`;
		text = "";
	};
	TOKEN.lastIndex = 0;
	for (let found = TOKEN.exec(body); found; found = TOKEN.exec(body)) {
		text += body.slice(at, found.index);
		at = TOKEN.lastIndex;
		if (found[5] !== undefined) {
			text += field(found[5], editor, settings) ?? found[0];
			continue;
		}
		const [, open, script, inner, close] = found;
		if (open === "-") text = text.replace(/\n$/, "");
		else if (open === "_") text = text.replace(/\s+$/, "");
		flush();
		code += script ? `${inner}\n` : `tR += show(${inner.trim().replace(/;+$/, "")});\n`;
		if (close === "-" && body[at] === "\n") at++;
		else if (close === "_") while (/\s/.test(body[at] ?? "")) at++;
		TOKEN.lastIndex = at;
	}
	text += body.slice(at);
	flush();
	return code;
}

const show = (value) => (value === undefined || value === null ? "" : String(value));

/** The filled-in template, with the places for the caret taken out and listed. */
function fill(template, editor, settings) {
	const code = compile(template.body, editor, settings);
	// Only `tp` is given to the script; the names of everything else the plugin has are shadowed.
	const run = new Function("tp", "show", "propo", "globalThis", "self", "window", `"use strict";\nlet tR = "";\n${code}\nreturn tR;`);
	const filled = String(run(makeTp(editor), show));
	const places = [];
	let text = "";
	let last = 0;
	for (const found of filled.matchAll(CURSORS)) {
		text += filled.slice(last, found.index);
		places.push({ number: Number(found[1]), at: text.length });
		last = found.index + found[0].length;
	}
	text += filled.slice(last);
	places.sort((a, b) => a.number - b.number || a.at - b.at);
	return { text, places: places.map(({ at }) => at) };
}

/** The templates in the file: a level 1 heading for each, and what follows it until the next. */
function templates(source) {
	const found = [];
	let fence = false;
	let current = null;
	for (const line of source.split("\n")) {
		if (/^[ \t]{0,3}(```|~~~)/.test(line)) fence = !fence;
		const heading = fence ? null : /^# +(.+?)(?: +#+)?\s*$/.exec(line);
		if (heading) {
			current = { title: heading[1].trim(), lines: [] };
			found.push(current);
		} else if (current) current.lines.push(line);
	}
	return found.map(({ title, lines }) => ({ title, body: lines.join("\n").replace(/^\n+|\n+$/g, "") }));
}

/** Puts `text` in place of the range, touching only what differs. */
function swap(editor, from, to, text) {
	const old = editor.text.slice(from, to);
	let start = 0;
	while (start < old.length && start < text.length && old[start] === text[start]) start++;
	let end = 0;
	while (end < old.length - start && end < text.length - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
	editor.replace(from + start, to - end, text.slice(start, text.length - end));
}

/** The places still to fill in, in the note they were made in. */
let pending = null;

function insert(editor, template) {
	const { from, to } = editor.selection;
	let filled;
	try {
		filled = fill(template, editor, propo.settings);
	} catch (error) {
		propo.notice(`Template “${template.title}” stopped: ${error && error.message ? error.message : error}`);
		return;
	}
	swap(editor, from, to, filled.text);
	const [first, ...rest] = filled.places.map((place) => from + place);
	editor.select(first ?? from + filled.text.length);
	pending = rest.length ? { path: editor.path, text: editor.text, places: rest } : null;
}

/** Moves the remembered places along with what has been typed since they were looked at. */
function follow(editor) {
	if (editor.path !== pending.path) {
		pending = null;
		return;
	}
	const before = pending.text;
	const after = editor.text;
	if (before === after) return;
	let start = 0;
	const shortest = Math.min(before.length, after.length);
	while (start < shortest && before[start] === after[start]) start++;
	let end = 0;
	while (end < shortest - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	const grew = after.length - before.length;
	pending.places = pending.places.map((place) => place <= start ? place : place >= before.length - end ? place + grew : after.length - end);
	pending.text = after;
}

propo.onKey((editor, { key, shift }) => {
	if (!pending) return false;
	follow(editor);
	if (!pending || key !== "Tab" || shift || !propo.settings.tab || editor.selection.from !== editor.selection.to) return false;
	const next = pending.places.shift();
	if (!pending.places.length) pending = null;
	editor.select(next);
	return true;
});

const used = new Set();
templates(propo.files["templates.md"] ?? "").forEach((template, index) => {
	let id = `template-${template.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || index + 1}`;
	while (used.has(id)) id += "-2";
	used.add(id);
	propo.addCommand({ id, name: `Template: ${template.title}`, run: (editor) => insert(editor, template) });
});
