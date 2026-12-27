// Dates from words. Days are counted from 1970-01-01, so none of this depends on a time zone.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_SHORT = MONTHS.map((name) => name.slice(0, 3));
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Monday is 0 here; `wd` below counts the same way.
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAY_NAMES = new Map();
WEEKDAYS.forEach((name, at) => {
	WEEKDAY_NAMES.set(name, at);
	WEEKDAY_NAMES.set(name.slice(0, 3), at);
});
for (const [name, at] of [["tues", 1], ["weds", 2], ["thur", 3], ["thurs", 3]]) WEEKDAY_NAMES.set(name, at);
const MONTH_NAMES = new Map();
MONTHS.forEach((name, at) => {
	MONTH_NAMES.set(name, at + 1);
	MONTH_NAMES.set(name.slice(0, 3), at + 1);
});
MONTH_NAMES.set("sept", 9);
const NUMBERS = new Map(["a", "an", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
	.map((word, at) => [word, at < 2 ? 1 : at - 1]));

const month = `(${[...MONTH_NAMES.keys()].sort((a, b) => b.length - a.length).join("|")})`;
const weekday = `(${[...WEEKDAY_NAMES.keys()].sort((a, b) => b.length - a.length).join("|")})`;
const RELATIVE = new RegExp(`^(in )?(\\d+|${[...NUMBERS.keys()].join("|")}) ?(day|week|month|year|d|w|m|y)s?( ago| from now| later)?$`);
const WEEKDAY = new RegExp(`^(?:(this|next|last|previous|coming|upcoming) )?${weekday}$`);
const PERIOD = /^(this|next|last) (week|month|year)$/;
const BOUNDARY = new RegExp(`^(end|start|beginning) of (?:the )?(?:(this|next|last) )?(week|month|year|${month.slice(1)}$`);
const MID = new RegExp(`^mid(?:dle)? ?(?:of )?(?:the )?${month}(?: (\\d{4}))?$`);
const DAY_MONTH = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${month}(?:,? (\\d{4}))?$`);
const MONTH_DAY = new RegExp(`^${month} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`);
const MONTH_YEAR = new RegExp(`^${month}(?: (\\d{4}))?$`);
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

// Days since 1970-01-01 of a date, and the date of such a day (Howard Hinnant's algorithms).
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

/** Monday is 0. */
function wd(z) {
	return (((z + 3) % 7) + 7) % 7;
}

function monthLength(year, mon) {
	return days(mon === 12 ? year + 1 : year, mon === 12 ? 1 : mon + 1, 1) - days(year, mon, 1);
}

function valid(year, mon, day) {
	return mon >= 1 && mon <= 12 && day >= 1 && day <= monthLength(year, mon);
}

/** A month later or earlier, on the same day of the month or else the last one. */
function addMonths(z, count) {
	const { y, m, d } = civil(z);
	const total = y * 12 + (m - 1) + count;
	const year = Math.floor(total / 12);
	const mon = total - year * 12 + 1;
	return days(year, mon, Math.min(d, monthLength(year, mon)));
}

/** The next time a month and day come round, today included. */
function upcoming(today, mon, day) {
	const { y } = civil(today);
	for (let year = y; year <= y + 8; year++) {
		if (valid(year, mon, day) && days(year, mon, day) >= today) return days(year, mon, day);
	}
	return null;
}

function dated(year, mon, day) {
	return valid(year, mon, day) ? days(year, mon, day) : null;
}

const UNIT_DAYS = { day: 1, d: 1, week: 7, w: 7 };

function shifted(today, count, unit) {
	if (unit in UNIT_DAYS) return today + count * UNIT_DAYS[unit];
	return addMonths(today, unit[0] === "y" ? count * 12 : count);
}

function weekdayDate(today, prefix, name) {
	const target = WEEKDAY_NAMES.get(name);
	const monday = today - wd(today);
	if (prefix === "this") return monday + target;
	if (prefix === "next") return monday + 7 + target;
	if (prefix === "last" || prefix === "previous") {
		const back = (wd(today) - target + 7) % 7;
		return today - (back || 7);
	}
	return today + ((target - wd(today) + 7) % 7);
}

function boundary(today, found) {
	const [, edge, when, unit, named] = found;
	const end = edge === "end";
	const step = when === "next" ? 1 : when === "last" ? -1 : 0;
	if (unit === "week") {
		const monday = today + step * 7 - wd(today);
		return end ? monday + 6 : monday;
	}
	if (unit === "month") {
		const { y, m } = civil(addMonths(today, step));
		return end ? days(y, m, monthLength(y, m)) : days(y, m, 1);
	}
	if (unit === "year") {
		const { y } = civil(today);
		return end ? days(y + step, 12, 31) : days(y + step, 1, 1);
	}
	const mon = MONTH_NAMES.get(named ?? unit);
	if (!mon) return null;
	const { y } = civil(today);
	for (let year = y; year <= y + 1; year++) {
		const day = end ? monthLength(year, mon) : 1;
		if (days(year, mon, day) >= today) return days(year, mon, day);
	}
	return null;
}

const FIXED = new Map([["today", 0], ["now", 0], ["tomorrow", 1], ["tmr", 1], ["tmrw", 1], ["yesterday", -1], ["day after tomorrow", 2], ["day before yesterday", -2]]);

/** The day that words stand for, counted from today (itself a count of days), or null. */
function parse(words, today) {
	const text = words.toLowerCase().trim().replace(/\s+/g, " ").replace(/^(on|the) /, "");
	if (!text) return null;
	if (FIXED.has(text)) return today + FIXED.get(text);
	let found = ISO.exec(text);
	if (found) return dated(+found[1], +found[2], +found[3]);
	if ((found = RELATIVE.exec(text))) {
		const count = /^\d/.test(found[2]) ? Number(found[2]) : NUMBERS.get(found[2]);
		const back = found[4] === " ago";
		return shifted(today, back ? -count : count, found[3]);
	}
	if ((found = WEEKDAY.exec(text))) return weekdayDate(today, found[1], found[2]);
	if ((found = PERIOD.exec(text))) return shifted(today, found[1] === "next" ? 1 : found[1] === "last" ? -1 : 0, found[2]);
	if ((found = BOUNDARY.exec(text))) return boundary(today, found);
	if ((found = MID.exec(text))) {
		const mon = MONTH_NAMES.get(found[1]);
		return found[2] ? dated(+found[2], mon, 15) : upcoming(today, mon, 15);
	}
	if ((found = DAY_MONTH.exec(text))) {
		const mon = MONTH_NAMES.get(found[2]);
		return found[3] ? dated(+found[3], mon, +found[1]) : upcoming(today, mon, +found[1]);
	}
	if ((found = MONTH_DAY.exec(text))) {
		const mon = MONTH_NAMES.get(found[1]);
		return found[3] ? dated(+found[3], mon, +found[2]) : upcoming(today, mon, +found[2]);
	}
	if ((found = MONTH_YEAR.exec(text))) {
		const mon = MONTH_NAMES.get(found[1]);
		return found[2] ? dated(+found[2], mon, 1) : upcoming(today, mon, 1);
	}
	return null;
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

function capital(word) {
	return word[0].toUpperCase() + word.slice(1);
}

/** A day written by a format such as `YYYY-MM-DD`; `[text]` is kept as it is. */
function format(z, clock, pattern) {
	const { y, m, d } = civil(z);
	const hour12 = clock.h % 12 || 12;
	const values = {
		YYYY: String(y), YY: two(y % 100), MMMM: capital(MONTHS[m - 1]), MMM: capital(MONTH_SHORT[m - 1]), MM: two(m), M: String(m),
		dddd: DAYS[(wd(z) + 1) % 7], ddd: DAYS[(wd(z) + 1) % 7].slice(0, 3), Do: ordinal(d), DD: two(d), D: String(d),
		HH: two(clock.h), H: String(clock.h), hh: two(hour12), h: String(hour12), mm: two(clock.m), m: String(clock.m),
		ss: two(clock.s), s: String(clock.s), A: clock.h < 12 ? "AM" : "PM", a: clock.h < 12 ? "am" : "pm",
	};
	return pattern.replace(TOKENS, (token, kept) => kept ?? values[token]);
}

const STATIC = [
	"today", "tomorrow", "yesterday", "day after tomorrow", "day before yesterday",
	...WEEKDAYS,
	...WEEKDAYS.map((name) => `next ${name}`),
	...WEEKDAYS.map((name) => `last ${name}`),
	"this week", "next week", "last week", "this month", "next month", "last month", "this year", "next year", "last year",
	"end of week", "end of month", "end of year", "start of week", "start of month", "start of year",
	...MONTHS, ...MONTHS.map((name) => `mid ${name}`), ...MONTHS.map((name) => `end of ${name}`),
];
const UNITS = ["day", "week", "month", "year"];

/** Phrases to offer for what has been typed after the trigger, each with its day. */
function candidates(query, today) {
	const typed = query.toLowerCase().replace(/\s+/g, " ");
	const words = typed.trimEnd();
	const found = [];
	const seen = new Set();
	const add = (label, z) => {
		if (z === null || seen.has(label) || found.length >= 10) return;
		seen.add(label);
		found.push({ label, z });
	};
	const near = [];
	for (const label of STATIC) {
		if (label.startsWith(typed)) add(label, parse(label, today));
		else if (label.includes(` ${typed}`)) near.push(label);
	}
	const count = /^(?:in )?(\d+) ?([a-z]*)$/.exec(words);
	if (count) {
		const number = Number(count[1]);
		const unit = count[2];
		for (const name of UNITS) {
			if (!name.startsWith(unit)) continue;
			const noun = number === 1 ? name : `${name}s`;
			add(`in ${number} ${noun}`, shifted(today, number, name));
			add(`${number} ${noun} ago`, shifted(today, -number, name));
		}
		if (unit && number >= 1 && number <= 31) {
			for (const name of MONTHS) if (name.startsWith(unit)) add(`${number} ${name}`, parse(`${number} ${name}`, today));
		}
	}
	const ago = /^(\d+) (day|week|month|year)s? a[a-z]*$/.exec(words);
	if (ago) add(`${ago[1]} ${ago[2]}${ago[1] === "1" ? "" : "s"} ago`, shifted(today, -Number(ago[1]), ago[2]));
	for (const label of near) add(label, parse(label, today));
	// What was typed, when it is a date by itself that none of these says already.
	const exact = typed === words ? parse(words, today) : null;
	if (exact !== null && !found.some(({ z }) => z === exact)) add(words, exact);
	return found;
}

function now() {
	const date = new Date();
	return {
		today: days(date.getFullYear(), date.getMonth() + 1, date.getDate()),
		clock: { h: date.getHours(), m: date.getMinutes(), s: date.getSeconds() },
	};
}

const BEFORE_TRIGGER = /[\s(\[{"'“‘]/;
const QUERY = /^[\p{L}\p{N}][\p{L}\p{N} ,.-]{0,30}$/u;

/** Where the caret has to be left alone: code, formulas, properties. */
function guarded(editor, start) {
	if (editor.code || editor.math) return true;
	const text = editor.text;
	if (!text.startsWith("---\n")) return false;
	const end = text.indexOf("\n---", 3);
	return end < 0 || start <= end;
}

/** The trigger and what follows it before the caret: `@next fri`. */
function typing(editor) {
	const { from, to } = editor.selection;
	const trigger = String(propo.settings.trigger || "@");
	if (from !== to) return null;
	const line = editor.line(to);
	const before = editor.text.slice(Math.max(line.from, to - 60), to);
	const at = before.lastIndexOf(trigger);
	if (at < 0) return null;
	const query = before.slice(at + trigger.length);
	// An address such as me@example.com has a letter in front of the @.
	const place = to - before.length + at;
	if (!QUERY.test(query) || (place > line.from && !BEFORE_TRIGGER.test(editor.text[place - 1]))) return null;
	const next = editor.text[to];
	if (next && /[\p{L}\p{N}]/u.test(next)) return null;
	return guarded(editor, place) ? null : { start: place, query };
}

function written(z, words, shift) {
	const text = format(z, { h: 0, m: 0, s: 0 }, propo.settings.format || "YYYY-MM-DD");
	if (shift) return `[[${text}|${words}]]`;
	return propo.settings.link ? `[[${text}]]` : text;
}

/** Puts `text` in place of the range, touching only what differs. */
function swap(editor, from, to, text) {
	const old = editor.text.slice(from, to);
	let start = 0;
	while (start < old.length && start < text.length && old[start] === text[start]) start++;
	let end = 0;
	while (end < old.length - start && end < text.length - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
	editor.replace(from + start, to - end, text.slice(start, text.length - end));
	editor.select(from + text.length);
}

propo.suggest((editor) => {
	const typed = typing(editor);
	if (!typed) return null;
	const { today } = now();
	const dateFormat = propo.settings.format || "YYYY-MM-DD";
	const items = candidates(typed.query, today).map(({ label, z }) => ({
		label,
		detail: format(z, { h: 0, m: 0, s: 0 }, dateFormat),
		run(page, { from, to, shift }) {
			swap(page, from, to, written(z, label, shift));
		},
	}));
	return items.length ? { from: typed.start, to: editor.caret, items } : null;
});

propo.addCommand({
	id: "insert-date",
	name: "Insert Date",
	run(editor) {
		const { from, to } = editor.selection;
		swap(editor, from, to, written(now().today, "", false));
	},
});

propo.addCommand({
	id: "insert-time",
	name: "Insert Time",
	run(editor) {
		const { from, to } = editor.selection;
		const { today, clock } = now();
		swap(editor, from, to, format(today, clock, propo.settings.timeFormat || "HH:mm"));
	},
});

propo.addCommand({
	id: "insert-datetime",
	name: "Insert Date and Time",
	run(editor) {
		const { from, to } = editor.selection;
		const { today, clock } = now();
		swap(editor, from, to, `${written(today, "", false)} ${format(today, clock, propo.settings.timeFormat || "HH:mm")}`);
	},
});

propo.addCommand({
	id: "date-from-selection",
	name: "Turn Selection into Date",
	run(editor) {
		const { from, to, text } = editor.selection;
		if (!text.trim()) return propo.notice("Select the words to turn into a date.");
		const z = parse(text, now().today);
		if (z === null) return propo.notice("No date found in the selection.");
		const lead = text.length - text.trimStart().length;
		swap(editor, from + lead, to - (text.length - text.trimEnd().length), written(z, text.trim(), false));
	},
});
