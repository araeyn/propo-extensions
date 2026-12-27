// Each typed key may turn what is before the caret into a better character. The key is typed first
// and the swap comes after an undo stop, so Undo gives back what was typed, and so does Backspace
// right after.

const FRACTIONS = {
	"1/2": "\u00bd", "1/3": "\u2153", "2/3": "\u2154", "1/4": "\u00bc", "3/4": "\u00be", "1/5": "\u2155",
	"2/5": "\u2156", "3/5": "\u2157", "4/5": "\u2158", "1/6": "\u2159", "5/6": "\u215a", "1/7": "\u2150",
	"1/8": "\u215b", "3/8": "\u215c", "5/8": "\u215d", "7/8": "\u215e", "1/9": "\u2151", "1/10": "\u2152",
};
const OPENING = /[\s([{<\u2014\u2013\u2018\u201c/-]/;
const AFTER_FRACTION = new Set([" ", ",", ";", ":", "!", "?", ")"]);
const EN = "\u2013";

/** The last swap made, so that Backspace right after it can undo it. */
let last = null;

function inProperties(text, at) {
	if (!text.startsWith("---\n")) return false;
	const close = /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/g;
	close.lastIndex = 3;
	const found = close.exec(text);
	return found !== null && at < found.index + found[0].length;
}

/** Whether the caret is where nothing may change: code, formulas, properties, links, comments. */
function guarded(editor) {
	if (editor.code || editor.math || inProperties(editor.text, editor.caret)) return true;
	const line = editor.line();
	const before = line.text.slice(0, editor.caret - line.from);
	const after = line.text.slice(editor.caret - line.from);
	if (/\S*:\/\/\S*$/.test(before) || /(?:^|\s)www\.\S*$/.test(before)) return true;
	if (before.lastIndexOf("[[") > before.lastIndexOf("]]")) return true;
	if (before.lastIndexOf("](") > before.lastIndexOf(")")) return true;
	if (before.lastIndexOf("[") > before.lastIndexOf("]") && /^[^[\]]*\]\(/.test(after)) return true;
	if (before.lastIndexOf("<!--") > before.lastIndexOf("-->")) return true;
	if (/<[A-Za-z][^<>]*=[^<>]*$/.test(before) || /<(?:https?|mailto):[^>\s]*$/.test(before)) return true;
	return (before.split("%%").length - 1) % 2 === 1;
}

function quote(before, key) {
	const prev = before.slice(-1);
	if (prev === "\\") return null;
	const double = key === '"';
	const close = double ? "\u201d" : "\u2019";
	const start = before.length;
	if (/\d/.test(prev)) {
		const open = double ? (before.match(/\u201c/g) ?? []).length - (before.match(/\u201d/g) ?? []).length : 1;
		return open > 0 ? { start, text: close } : null;
	}
	if (!double && /\p{L}/u.test(prev)) return { start, text: close };
	if (prev === "" || OPENING.test(prev)) return { start, text: double ? "\u201c" : "\u2018" };
	return { start, text: close };
}

function dash(before, previous) {
	if (!propo.settings.dashes) return null;
	if (previous && previous.text === EN) return { start: previous.from, text: "\u2014", chain: true };
	if (!before.endsWith("-") || before.endsWith("--")) return null;
	const rest = before.slice(0, -1);
	if (!/\S/.test(rest) || /[|:!]\s*$/.test(rest)) return null;
	return { start: before.length - 1, text: EN };
}

/** What a typed `key` after `before` becomes, as { start (in the line), text, tail }, or null. */
function change(before, key, previous) {
	const s = propo.settings;
	switch (key) {
		case '"':
		case "'":
			return s.quotes ? quote(before, key) : null;
		case "-":
			if (s.arrows && /(?<!<)<$/.test(before)) return { start: before.length - 1, text: "\u2190" };
			return dash(before, previous);
		case ".":
			return s.ellipsis && before.endsWith("..") && before.slice(-3, -2) !== "." ? { start: before.length - 2, text: "\u2026" } : null;
		case ">": {
			if (s.arrows) {
				if (previous && (previous.text === EN || previous.text === "\u2190")) {
					return { start: previous.from, text: previous.text === EN ? "\u2192" : "\u2194", chain: true };
				}
				if (before.endsWith("\u2190")) return { start: before.length - 1, text: "\u2194" };
				const dashes = /(?<!-)-{1,2}$/.exec(before);
				if (dashes) return { start: dashes.index, text: "\u2192" };
				if (/(?<![=!<>])=$/.test(before)) return { start: before.length - 1, text: "\u21d2" };
			}
			if (s.guillemets && before.endsWith(">") && /[^>\s]/.test(before)) return { start: before.length - 1, text: "\u00bb" };
			return null;
		}
		case "<":
			return s.guillemets && before.endsWith("<") && !before.endsWith("<<") ? { start: before.length - 1, text: "\u00ab" } : null;
		case "=":
			if (!s.comparisons) return null;
			if (before.endsWith("<")) return { start: before.length - 1, text: "\u2264" };
			if (before.endsWith("!")) return { start: before.length - 1, text: "\u2260" };
			return before.endsWith(">") && /[^>\s]/.test(before) ? { start: before.length - 1, text: "\u2265" } : null;
		default: {
			if (!s.fractions || !AFTER_FRACTION.has(key)) return null;
			const m = /(?<![\w/.,])(\d{1,2})\/(\d{1,2})$/.exec(before);
			const found = m && FRACTIONS[`${m[1]}/${m[2]}`];
			return found ? { start: m.index, text: found, tail: true } : null;
		}
	}
}

function give(editor) {
	const l = last;
	if (!l || l.path !== editor.path) return false;
	const { from, to } = editor.selection;
	if (from !== to || to !== l.to || editor.text.slice(l.from, l.to) !== l.text) return false;
	editor.replace(l.from, l.to, l.original);
	last = null;
	return true;
}

/** The swap just before the caret, if the caret is still right after it. */
function justBefore(editor) {
	const l = last;
	const ok = l && l.path === editor.path && l.to === editor.caret && editor.text.slice(l.from, l.to) === l.text;
	return ok ? l : null;
}

propo.onKey((editor, { key }) => {
	if (key === "Backspace") return give(editor);
	const previous = justBefore(editor);
	last = null;
	if (key.length !== 1) return false;
	const { from, to } = editor.selection;
	if (from !== to) return false;
	const line = editor.line();
	const before = line.text.slice(0, to - line.from);
	const found = change(before, key, previous);
	if (!found || guarded(editor)) return false;
	const start = found.chain ? found.start : line.from + found.start;
	editor.insert(key);
	editor.undoStop();
	const end = found.tail ? to : to + 1;
	const original = found.chain ? previous.original + key : editor.text.slice(start, end);
	editor.replace(start, end, found.text);
	last = { path: editor.path, from: start, to: start + found.text.length, text: found.text, original };
	return true;
});
