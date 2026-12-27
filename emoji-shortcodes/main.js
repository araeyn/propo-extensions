// Emoji shortcodes: `:joy:` becomes the emoji, and `:jo` lists matches.

let table = null;
let loaded = null;

/** The list as pairs of code and emoji, read again only when the file changes. */
function emoji() {
	const source = propo.files["emoji.txt"] ?? "";
	if (table && loaded === source) return table;
	loaded = source;
	table = new Map();
	for (const line of source.split("\n")) {
		const space = line.indexOf(" ");
		if (space <= 0) continue;
		const code = line.slice(0, space);
		const glyph = line.slice(space + 1).trim();
		if (glyph && /^[a-z0-9_+-]+$/.test(code)) table.set(code, glyph);
	}
	return table;
}

/** Whether the caret is where a shortcode must be left alone: code, formulas, properties, links. */
function guarded(editor, lineStart, colon) {
	if (editor.code || editor.math) return true;
	const text = editor.text;
	if (text.startsWith("---\n") || text.startsWith("---\r")) {
		const end = text.indexOf("\n---", 3);
		if (end < 0 || colon <= end) return true;
	}
	// The word before the colon, up to a space: a web address has `://` in it.
	const before = editor.text.slice(lineStart, colon);
	const token = before.slice(before.lastIndexOf(" ") + 1);
	return token.includes("://") || /^(www\.|\[.*\]\()/.test(token);
}

/** The shortcode being typed before the caret: where its colon is and what comes after it. */
function typing(editor, closed) {
	const { from, to } = editor.selection;
	if (from !== to) return null;
	const line = editor.line(to);
	const before = editor.text.slice(Math.max(line.from, to - 40), to);
	const found = /(^|[^\p{L}\p{N}:])(:)([a-z0-9_+-]*)$/u.exec(before);
	if (!found) return null;
	const colon = to - found[3].length - 1;
	if (!closed && found[3].length < 2) return null;
	if (closed && !found[3]) return null;
	return { colon, name: found[3], line };
}

propo.onKey((editor, { key }) => {
	if (!propo.settings.replace || key !== ":") return false;
	const found = typing(editor, true);
	if (!found) return false;
	const glyph = emoji().get(found.name);
	if (!glyph || guarded(editor, found.line.from, found.colon)) return false;
	// Typed first, so that Undo gives back the colon and the code.
	editor.insert(":");
	editor.undoStop();
	editor.replace(found.colon, editor.caret, glyph);
	return true;
});

propo.suggest((editor) => {
	if (!propo.settings.list) return null;
	const found = typing(editor, false);
	if (!found) return null;
	// Not before a letter of the same word, such as in the middle of `:joy:`.
	const next = editor.text[editor.caret];
	if (next && /[a-z0-9_+:-]/i.test(next)) return null;
	if (guarded(editor, found.line.from, found.colon)) return null;
	const starts = [];
	const inside = [];
	for (const [code, glyph] of emoji()) {
		const at = code.indexOf(found.name);
		if (at === 0) starts.push({ code, glyph });
		else if (at > 0) inside.push({ code, glyph });
	}
	if (!starts.length && !inside.length) return null;
	// Shorter codes are closer to what was typed.
	const order = (a, b) => a.code.length - b.code.length || (a.code < b.code ? -1 : 1);
	const items = starts.sort(order).concat(inside.sort(order)).slice(0, 20)
		.map(({ code, glyph }) => ({ label: `:${code}:`, detail: glyph, insert: glyph }));
	return { from: found.colon, to: editor.caret, items };
});
