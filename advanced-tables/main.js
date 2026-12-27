"use strict";

const PREFIX = /^(?:[ \t]*>)*[ \t]*/;
const DELIMITER = /^:?-+:?$/;
const FORMULAS = /^(?:<!--\s*TBLFM:([\s\S]*?)-->|#\+TBLFM:(.*?))\s*$/;
const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|"((?:[^"\\]|\\.)*)"|(@(?:[<>I]|[+-]?\d+)(?:\$(?:[<>]|[+-]?\d+))?|\$(?:[<>]|[+-]?\d+))|([a-z_]+)|(\.\.|<=|>=|==|!=|<>|[-+*\/(),<>=]))/iy;

// ---- Reading tables -----------------------------------------------------------------------------

/** Where the properties at the top of the note end, or 0. */
function propertiesEnd(text) {
	if (!text.startsWith("---\n")) return 0;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text.slice(3));
	return close ? 3 + close.index + close[0].length : 0;
}

/** The places of the cells in a line, which may leave out the pipes at its ends. */
function split(line) {
	const cuts = [];
	for (let i = 0; i < line.length; i++) {
		if (line[i] === "\\") i++;
		else if (line[i] === "|") cuts.push(i);
	}
	const parts = [];
	let at = 0;
	for (const cut of cuts) {
		parts.push([at, cut]);
		at = cut + 1;
	}
	parts.push([at, line.length]);
	if (cuts.length && line.slice(0, cuts[0]).trim() === "") parts.shift();
	if (cuts.length && line.slice(cuts[cuts.length - 1] + 1).trim() === "") parts.pop();
	return parts.map(([from, to]) => ({ from, to, text: line.slice(from, to).trim() }));
}

const quoteDepth = (prefix) => prefix.split(">").length - 1;

/** Every table in the note, with the formula lines under it. */
function findTables(text) {
	const lines = [];
	let at = 0;
	for (const t of text.split("\n")) {
		lines.push({ start: at, text: t });
		at += t.length + 1;
	}
	const props = propertiesEnd(text);
	const tables = [];
	let fence = null;
	let math = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line.start < props) continue;
		const prefix = PREFIX.exec(line.text)[0];
		const body = line.text.slice(prefix.length);
		const mark = /^(`{3,}|~{3,})/.exec(body);
		if (mark) {
			if (!fence) fence = mark[1];
			else if (mark[1][0] === fence[0] && mark[1].length >= fence.length && body.trim() === mark[1]) fence = null;
			continue;
		}
		if (fence) continue;
		if (body.includes("$$")) {
			if (body.split("$$").length % 2 === 0) math = !math;
			continue;
		}
		if (math || !body.includes("|") || i + 1 >= lines.length) continue;
		const next = lines[i + 1];
		const nextPrefix = PREFIX.exec(next.text)[0];
		const nextBody = next.text.slice(nextPrefix.length);
		const head = split(body);
		const rule = split(nextBody);
		if (!rule.length || rule.length !== head.length || !rule.every((c) => DELIMITER.test(c.text))) continue;
		if (rule.length === 1 && !nextBody.includes("|")) continue;
		if (quoteDepth(prefix) !== quoteDepth(nextPrefix)) continue;
		const table = { prefix, lines: [line, next], rows: [head.map((c) => c.text)], marks: [head.map(({ from, to }) => ({ from, to }))], rule: rule.map((c) => c.text), formulas: [], formulaLines: [] };
		let j = i + 2;
		for (; j < lines.length; j++) {
			const p = PREFIX.exec(lines[j].text)[0];
			const b = lines[j].text.slice(p.length);
			if (b.trim() === "" || !b.includes("|") || quoteDepth(p) !== quoteDepth(prefix) || FORMULAS.test(b)) break;
			const cells = split(b);
			table.lines.push(lines[j]);
			table.rows.push(cells.map((c) => c.text));
			table.marks.push(cells.map(({ from, to }) => ({ from, to })));
		}
		for (; j < lines.length; j++) {
			const p = PREFIX.exec(lines[j].text)[0];
			const f = FORMULAS.exec(lines[j].text.slice(p.length));
			if (!f) break;
			table.lines.push(lines[j]);
			table.formulaLines.push(lines[j]);
			table.formulas.push((f[1] ?? f[2]).trim());
		}
		const last = table.lines[table.lines.length - 1];
		table.from = line.start;
		table.to = last.start + last.text.length;
		table.rowCount = table.rows.length;
		tables.push(table);
		i = j - 1;
	}
	return tables;
}

// ---- Writing tables -----------------------------------------------------------------------------

/** How wide a text is in a monospaced line: wide letters count twice and marks not at all. */
function widthOf(text) {
	let total = 0;
	for (const ch of text) {
		const c = ch.codePointAt(0);
		if (c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || /\p{M}/u.test(ch)) continue;
		const wide = (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff)
			|| (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1f64f)
			|| (c >= 0x1f680 && c <= 0x1f6ff) || (c >= 0x1f900 && c <= 0x1f9ff) || (c >= 0x20000 && c <= 0x3fffd);
		total += wide ? 2 : 1;
	}
	return total;
}

function alignOf(cell) {
	const left = cell.startsWith(":");
	const right = cell.endsWith(":");
	return left && right ? "center" : right ? "right" : left ? "left" : "";
}

function ruleCell(align, width) {
	if (align === "center") return ":" + "-".repeat(width - 2) + ":";
	if (align === "right") return "-".repeat(width - 1) + ":";
	if (align === "left") return ":" + "-".repeat(width - 1);
	return "-".repeat(width);
}

/** The lines of a table with every column as wide as its widest cell, and where each cell's text begins. */
function layout(prefix, rows, aligns) {
	const columns = Math.max(aligns.length, ...rows.map((r) => r.length));
	const widths = Array.from({ length: columns }, (_, c) => Math.max(3, ...rows.map((r) => widthOf(r[c] ?? ""))));
	const starts = [];
	const place = (cells, row) => {
		const parts = [];
		const at = [];
		let column = prefix.length + 2;
		cells.forEach((cell, c) => {
			const gap = widths[c] - widthOf(cell);
			const align = aligns[c] ?? "";
			const before = align === "right" ? gap : align === "center" ? Math.floor(gap / 2) : 0;
			parts.push(" ".repeat(before) + cell + " ".repeat(gap - before));
			at.push(column + before);
			column += widths[c] + 3;
		});
		starts[row] = at;
		return prefix + "| " + parts.join(" | ") + " |";
	};
	const padded = rows.map((r) => Array.from({ length: columns }, (_, c) => r[c] ?? ""));
	const out = [place(padded[0], 0)];
	out.push(prefix + "| " + widths.map((w, c) => ruleCell(aligns[c] ?? "", w)).join(" | ") + " |");
	for (let r = 1; r < padded.length; r++) out.push(place(padded[r], r));
	return { lines: out, starts };
}

/** Where a place inside the old text of a table is in the new one. */
function carry(table, made, offset) {
	const at = table.lines.findIndex((l, i) => offset <= l.start + l.text.length && (i + 1 >= table.lines.length || offset < table.lines[i + 1].start));
	const index = Math.max(at, 0);
	let newStart = 0;
	for (let i = 0; i < index; i++) newStart += made.all[i].length + 1;
	const line = table.lines[index];
	if (index >= made.lines.length) return newStart + offset - line.start;
	if (offset >= line.start + line.text.length) return newStart + made.all[index].length;
	if (index === 1) return newStart + table.prefix.length + 2;
	const row = index === 0 ? 0 : index - 1;
	const relative = offset - line.start - table.prefix.length;
	const marks = table.marks[row];
	let c = 0;
	while (c + 1 < marks.length && relative >= marks[c + 1].from) c++;
	const mark = marks[c];
	if (!mark) return newStart + table.prefix.length + 2;
	const lead = line.text.slice(table.prefix.length + mark.from, table.prefix.length + mark.to).search(/\S|$/);
	const inside = Math.min(Math.max(relative - mark.from - lead, 0), table.rows[row][c].length);
	return newStart + made.starts[row][c] + inside;
}

// ---- Formulas -----------------------------------------------------------------------------------

class FormulaError extends Error {}

function tokens(source) {
	const out = [];
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < source.length) {
		if (/^\s*$/.test(source.slice(TOKEN.lastIndex))) break;
		const m = TOKEN.exec(source);
		if (!m) throw new FormulaError("Not understood");
		if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
		else if (m[2] !== undefined) out.push({ t: "str", v: m[2].replace(/\\(.)/g, "$1") });
		else if (m[3] !== undefined) out.push({ t: "ref", v: m[3] });
		else if (m[4] !== undefined) out.push({ t: "name", v: m[4].toLowerCase() });
		else out.push({ t: "op", v: m[5] });
	}
	return out;
}

/** The expression as a tree. */
function parseExpression(source) {
	const list = tokens(source);
	let at = 0;
	const op = (...names) => list[at]?.t === "op" && names.includes(list[at].v) ? list[at++].v : null;
	const expect = (name) => { if (!op(name)) throw new FormulaError(`Expected ${name}`); };
	function compare() {
		let left = sum();
		for (let o; (o = op("<", ">", "<=", ">=", "==", "=", "!=", "<>"));) left = { t: "bin", op: o, l: left, r: sum() };
		return left;
	}
	function sum() {
		let left = product();
		for (let o; (o = op("+", "-"));) left = { t: "bin", op: o, l: left, r: product() };
		return left;
	}
	function product() {
		let left = unary();
		for (let o; (o = op("*", "/"));) left = { t: "bin", op: o, l: left, r: unary() };
		return left;
	}
	function unary() {
		if (op("-")) return { t: "neg", e: unary() };
		if (op("+")) return unary();
		return primary();
	}
	function primary() {
		const token = list[at++];
		if (!token) throw new FormulaError("Unfinished");
		if (token.t === "num" || token.t === "str") return token;
		if (token.t === "ref") {
			if (op("..")) {
				const end = list[at++];
				if (!end || end.t !== "ref") throw new FormulaError("A range needs two ends");
				return { t: "range", a: token.v, b: end.v };
			}
			return token;
		}
		if (token.t === "name") {
			expect("(");
			const args = [];
			if (!op(")")) {
				do args.push(compare()); while (op(","));
				expect(")");
			}
			return { t: "call", name: token.v, args };
		}
		if (token.v === "(") {
			const inner = compare();
			expect(")");
			return inner;
		}
		throw new FormulaError("Unexpected");
	}
	const tree = compare();
	if (at < list.length) throw new FormulaError("Unexpected");
	return tree;
}

const NUMERIC = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

const DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/;
const DURATION = /^(\d+):(\d{2})$/;

/** A cell as a number when it is one: a date counts as local time in milliseconds, hours and minutes as a length of time. */
function numberOf(text) {
	if (typeof text === "number") return text;
	const t = text.trim();
	const date = DATE.exec(t);
	if (date) return new Date(+date[1], +date[2] - 1, +date[3], +(date[4] ?? 0), +(date[5] ?? 0)).getTime();
	const span = DURATION.exec(t);
	if (span) return (Number(span[1]) * 60 + Number(span[2])) * 60000;
	if (NUMERIC.test(t)) return Number(t);
	if (THOUSANDS.test(t)) return Number(t.replace(/,/g, ""));
	return null;
}

function demand(value) {
	const n = value === "" ? 0 : numberOf(value);
	if (n === null || Number.isNaN(n)) throw new FormulaError("Not a number");
	return n;
}

/** A place in the table written as `@2$3`, `$>` or `@-1`, with what is left out taken from the cell it is for. */
function place(ref, row, column, rows, columns) {
	const m = /^(?:@([<>I]|[+-]?\d+))?(?:\$([<>]|[+-]?\d+))?$/.exec(ref);
	const pick = (part, current, last, first) => {
		if (part === undefined) return current;
		if (part === "<") return first;
		if (part === ">") return last;
		if (part === "I") return 2;
		return /^[+-]/.test(part) ? current + Number(part) : Number(part);
	};
	return { row: pick(m[1], row, rows, 1), column: pick(m[2], column, columns, 1) };
}

function evaluate(tree, grid, row, column) {
	const rows = grid.length;
	const columns = Math.max(...grid.map((r) => r.length));
	const cell = (p) => {
		if (p.row < 1 || p.row > rows || p.column < 1 || p.column > columns) throw new FormulaError("Outside the table");
		return grid[p.row - 1][p.column - 1] ?? "";
	};
	const at = (ref) => place(ref, row, column, rows, columns);
	const values = (node) => {
		if (node.t === "range") {
			const a = at(node.a);
			const b = at(node.b);
			const out = [];
			for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
				for (let c = Math.min(a.column, b.column); c <= Math.max(a.column, b.column); c++) out.push(cell({ row: r, column: c }));
			}
			return out;
		}
		return [run(node)];
	};
	const run = (node) => {
		switch (node.t) {
			case "num": case "str": return node.v;
			case "ref": return cell(at(node.v));
			case "range": throw new FormulaError("A range needs a function");
			case "neg": return -demand(run(node.e));
			case "bin": return binary(node);
			default: return call(node);
		}
	};
	const binary = ({ op, l, r }) => {
		const a = run(l);
		const b = run(r);
		if (["<", ">", "<=", ">=", "==", "=", "!=", "<>"].includes(op)) {
			const [x, y] = numberOf(a) !== null && numberOf(b) !== null ? [numberOf(a), numberOf(b)] : [String(a), String(b)];
			const yes = op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : op === ">=" ? x >= y : op === "==" || op === "=" ? x === y : x !== y;
			return yes ? 1 : 0;
		}
		const x = demand(a);
		const y = demand(b);
		if (op === "+") return x + y;
		if (op === "-") return x - y;
		if (op === "*") return x * y;
		if (y === 0) throw new FormulaError("#DIV/0!");
		return x / y;
	};
	const call = ({ name, args }) => {
		if (name === "if") {
			if (args.length < 2 || args.length > 3) throw new FormulaError("if needs two or three values");
			const test = run(args[0]);
			const yes = typeof test === "string" ? test !== "" && numberOf(test) !== 0 : test !== 0;
			return yes ? run(args[1]) : args.length === 3 ? run(args[2]) : "";
		}
		if (name === "abs") return Math.abs(demand(run(args[0])));
		if (name === "round") return roundTo(demand(run(args[0])), args[1] ? demand(run(args[1])) : 0);
		const all = args.flatMap(values);
		const numbers = all.map(numberOf).filter((n) => n !== null);
		if (name === "count") return all.filter((v) => String(v).trim() !== "").length;
		if (name === "sum") return numbers.reduce((a, b) => a + b, 0);
		if (!numbers.length) throw new FormulaError("#DIV/0!");
		if (name === "mean" || name === "avg" || name === "average") return numbers.reduce((a, b) => a + b, 0) / numbers.length;
		if (name === "min") return Math.min(...numbers);
		if (name === "max") return Math.max(...numbers);
		throw new FormulaError(`There is no ${name}`);
	};
	return run(tree);
}

function roundTo(n, digits) {
	const scale = 10 ** digits;
	return Math.round((n + Number.EPSILON * Math.sign(n)) * scale) / scale;
}

const two = (n) => String(n).padStart(2, "0");

/** Milliseconds as a date and time in local time. */
function stamp(ms) {
	const d = new Date(ms);
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Milliseconds as hours and minutes. */
function clock(ms) {
	const minutes = Math.round(Math.abs(ms) / 60000);
	return `${ms < 0 ? "-" : ""}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** A result as it is written in a cell, by the format after the `;` if there is one. */
function shown(value, format) {
	if (typeof value === "string" && !(format && numberOf(value) !== null)) return value.replace(/\|/g, "\\|");
	if (typeof value === "string") value = numberOf(value);
	if (!Number.isFinite(value)) throw new FormulaError("#DIV/0!");
	if (format === "dt") return stamp(value);
	if (format === "hm") return clock(value);
	const fixed = /^%\.(\d+)f$/.exec(format ?? "");
	if (fixed) return value.toFixed(Number(fixed[1]));
	if (format === "%d") return String(Math.round(value));
	return String(Number(value.toPrecision(12)));
}

/** The places a formula's target names. */
function targets(target, rows, columns) {
	const range = target.split("..");
	if (!/^(?:@(?:[<>I]|\d+))?(?:\$(?:[<>]|\d+))?(?:\.\.(?:@(?:[<>I]|\d+))?(?:\$(?:[<>]|\d+))?)?$/.test(target) || target === "" || range.length > 2) {
		throw new FormulaError("Not a place");
	}
	const corner = (ref) => place(ref, 1, 1, rows, columns);
	const parts = range.map((ref) => ({ hasRow: ref.includes("@"), hasColumn: ref.includes("$"), at: corner(ref) }));
	const [a, b] = [parts[0], parts[parts.length - 1]];
	const list = [];
	// A target with no row is every row under the header; with no column, every column.
	const [r1, r2] = a.hasRow ? [a.at.row, b.at.row] : [2, rows];
	const [c1, c2] = a.hasColumn ? [a.at.column, b.at.column] : [1, columns];
	for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
		for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) list.push({ row: r, column: c });
	}
	return list;
}

/** Calculates the formulas under a table in a grid of cell texts, and says how many cells changed and how many failed. */
function calculate(formulas, grid) {
	let changed = 0;
	let failed = 0;
	for (const line of formulas) {
		for (const part of line.split("::")) {
			const equals = part.indexOf("=");
			if (equals < 0) {
				if (part.trim()) failed++;
				continue;
			}
			let source = part.slice(equals + 1);
			let format = null;
			const semi = source.lastIndexOf(";");
			if (semi >= 0 && /^\s*(?:%[^;]*|dt|hm|)\s*$/.test(source.slice(semi + 1))) {
				format = source.slice(semi + 1).trim();
				source = source.slice(0, semi);
			}
			const rows = grid.length;
			const columns = Math.max(...grid.map((r) => r.length));
			let tree;
			let list;
			try {
				tree = parseExpression(source);
				list = targets(part.slice(0, equals).trim(), rows, columns);
			} catch (error) {
				if (!(error instanceof FormulaError)) throw error;
				failed++;
				continue;
			}
			for (const { row, column } of list) {
				if (row < 1 || row > rows || column < 1 || column > columns) {
					failed++;
					continue;
				}
				let text;
				try {
					text = shown(evaluate(tree, grid, row, column), format);
				} catch (error) {
					if (!(error instanceof FormulaError)) throw error;
					text = error.message === "#DIV/0!" ? error.message : "#ERROR";
					failed++;
				}
				if (grid[row - 1][column - 1] !== text) {
					grid[row - 1][column - 1] = text;
					changed++;
				}
			}
		}
	}
	return { changed, failed };
}

// ---- Commands -----------------------------------------------------------------------------------

/** Where a place in the note ends up once the edits are made. */
function mapped(edits, offset) {
	let shift = 0;
	for (const e of edits) {
		if (offset < e.at) break;
		if (offset <= e.at + e.remove) return e.at + shift + e.carry(offset - e.at);
		shift += e.insert.length - e.remove;
	}
	return offset + shift;
}

function apply(editor, edits) {
	const { from, to } = editor.selection;
	const text = editor.text;
	const last = edits[edits.length - 1];
	let middle = "";
	let at = edits[0].at;
	for (const e of edits) {
		middle += text.slice(at, e.at) + e.insert;
		at = e.at + e.remove;
	}
	editor.replace(edits[0].at, last.at + last.remove, middle);
	editor.select(mapped(edits, from), mapped(edits, to));
}

/** The tables a command is for: the one the caret is in, or all of them when it is in none. */
function chosen(editor) {
	const tables = findTables(editor.text);
	const caret = editor.caret;
	const here = tables.filter((t) => t.from <= caret && caret <= t.to);
	return here.length ? here : tables;
}

/** The change that makes a table of the cells `rows`, with the formula lines as they were; null when it is that already. */
function edit(table, rows, aligns) {
	const made = layout(table.prefix, rows, aligns);
	made.all = [...made.lines, ...table.formulaLines.map((l) => l.text)];
	const text = made.all.join("\n");
	const old = table.lines.map((l) => l.text).join("\n");
	if (text === old) return null;
	return { at: table.from, remove: table.to - table.from, insert: text, carry: (offset) => carry(table, made, table.from + offset) };
}

function format(editor) {
	const tables = chosen(editor);
	if (!tables.length) return propo.notice("There are no tables.");
	const edits = tables.map((t) => edit(t, t.rows, t.rule.map(alignOf))).filter(Boolean);
	if (!edits.length) return propo.notice("The tables are already lined up.");
	apply(editor, edits);
}

function calculateCommand(editor) {
	const tables = chosen(editor).filter((t) => t.formulas.length);
	if (!tables.length) return propo.notice("There are no formulas.");
	const edits = [];
	let changed = 0;
	let failed = 0;
	for (const table of tables) {
		const grid = table.rows.map((r) => [...r]);
		const done = calculate(table.formulas, grid);
		changed += done.changed;
		failed += done.failed;
		const next = edit(table, grid, table.rule.map(alignOf));
		if (next) edits.push(next);
	}
	if (edits.length) apply(editor, edits);
	const said = [];
	if (changed) said.push(`Calculated ${changed} ${changed === 1 ? "cell" : "cells"}.`);
	if (failed) said.push("Some formulas could not be calculated.");
	if (!said.length) said.push("The formulas are up to date.");
	if (!edits.length || failed) propo.notice(said.join(" "));
	else if (changed > 1) propo.notice(said[0]);
}

function transpose(editor) {
	const tables = chosen(editor);
	if (!tables.length) return propo.notice("There are no tables.");
	let kept = false;
	const edits = tables.map((table) => {
		const columns = Math.max(...table.rows.map((r) => r.length));
		const rows = Array.from({ length: columns }, (_, c) => table.rows.map((r) => r[c] ?? ""));
		const made = layout(table.prefix, rows, []);
		const text = [...made.lines, ...table.formulaLines.map((l) => l.text)].join("\n");
		if (table.formulas.length) kept = true;
		return { at: table.from, remove: table.to - table.from, insert: text, carry: () => table.prefix.length + 2 };
	});
	apply(editor, edits);
	if (kept) propo.notice("The formulas under the tables were left as they were.");
}

propo.addCommand({ id: "format", name: "Format Tables", run: format });
propo.addCommand({ id: "calculate", name: "Calculate Formulas", run: calculateCommand });
propo.addCommand({ id: "transpose", name: "Transpose Table", run: transpose });
