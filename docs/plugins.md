A plugin is a folder with a script in it. It can change what a key does while you write, add commands, color parts of a note, show a formula as you type it, and bring its own styles.

To use one that is already written, open Settings › Plugins and click Install by its name.

To make your own, click New Plugin there. Propo makes a small working plugin and shows you its folder. Turn it on, open a note, and type `->`. After you change a file, switch back to Propo and the plugin is loaded again. Reload Plugins does the same by hand.

Plugins live in the `Plugins` folder of Propo's data folder, which the Plugins Folder button opens. To install one that isn't in the list, put its folder there and turn it on. When you update or remove one from the list, the files you edited stay.

## What a plugin can reach

A plugin is given the text of the note you are writing in and can change that text. It has no access to files, the network, your other notes or the rest of the app. A call that takes longer than two seconds is stopped. If a script fails, its error is shown under its name in Settings and the note is left as it was.

Obsidian plugins do not run in Propo. They are written for Obsidian's own editor and windows.

## The files

| File | What it is |
| --- | --- |
| `manifest.json` | The name of the plugin and its settings. Required. |
| `main.js` | The script. |
| `styles.css` | A [note theme](themes.md) that applies while the plugin is on. The theme you chose goes on top of it. |
| Other text files | Given to the script in `propo.files`. |

```json
{
	"id": "arrows",
	"name": "Arrows",
	"version": "1.0.0",
	"author": "You",
	"description": "Writes an arrow for ->",
	"files": [{ "name": "list.txt", "title": "List of Arrows" }],
	"settings": [
		{ "key": "on", "title": "Write arrows", "default": true },
		{ "key": "style", "title": "Style", "default": "thin", "options": ["thin", "thick"] },
		{ "key": "word", "title": "Word", "default": "to" }
	]
}
```

`id` has to be the same as the folder's name. Each entry in `files` gets an Edit button in Settings. A setting whose default is `true` or `false` is a switch, one with `options` is a list to choose from, and any other is a text field.

Propo compares `version` with the one in the list to tell whether there is an update.

## The script

`main.js` runs once when the plugin starts. The global `propo` has everything it can use.

| | |
| --- | --- |
| `propo.settings` | The current settings, by key. |
| `propo.files` | The plugin's text files, by name. |
| `propo.onKey(run)` | `run(editor, { key, shift })` is called before a key does its usual work. `key` is the character typed, or `Tab`, `Enter` or `Backspace`. Return `true` if you handled it. |
| `propo.addCommand({ id, name, key, run })` | Adds a command to the command palette. `key` is optional, such as `mod+shift+d`. `mod` is Command on a Mac and Control elsewhere. |
| `propo.highlight(run)` | `run(editor)` returns a list of `{ from, to, color, background }`. |
| `propo.preview(run)` | `run(editor)` returns `{ from, to, tex, display }` to show a drawn formula by that text, or `null`. |
| `propo.suggest(run)` | `run(editor)` returns `{ from, to, items }` to list suggestions at the caret, or `null`. Each item has a `label`, and may have a `detail` shown beside it. Picking one puts its `insert`, or else its `label`, in place of `from` to `to`, or calls its `run(editor, { from, to, shift })`. |
| `propo.onPaste(run)` | `run(editor, text)` is called before text is pasted. Return `true` if you handled it. |
| `propo.status(run)` | `run(editor)` returns a few words to show at the bottom of the page, or `""`. |
| `propo.holdCaret(at)` | Keeps the line you write at one height of the page, from 0 at the top to 1 at the bottom. `null` stops it. |
| `propo.onSettings(run)` | `run(settings)` is called when a setting changes. |
| `propo.notice(text)` | Shows a short message. |
| `propo.saveFile(name, text)` | Saves a text file in the plugin's folder. |

## The editor

Positions are counted the way JavaScript counts characters in a string.

| | |
| --- | --- |
| `editor.text` | The whole note. |
| `editor.path` | Where the note is in the vault. |
| `editor.selection` | `{ from, to, text }` |
| `editor.caret` | The end of the selection. |
| `editor.line(at)` | `{ from, to, text }` of the line at a position, or at the caret. |
| `editor.math` | The formula around the caret, or `null`: `{ from, to, outer, display }`. `from` and `to` are inside the dollar signs and `outer` includes them. |
| `editor.code` | The code around the caret, or `null`: `{ from, to, language, block }`. |
| `editor.insert(text)` | Replaces the selection and puts the caret after it. |
| `editor.replace(from, to, text)` | Replaces part of the note. |
| `editor.select(from, to)` | Moves the caret or selects. |
| `editor.undoStop()` | Undo takes back what comes after this first, then what came before. |

`highlight`, `preview`, `suggest` and `status` run each time the text or the caret changes, so keep them quick.

## LaTeX Suite

LaTeX Suite is a port of [Obsidian LaTeX Suite](https://github.com/artisticat1/obsidian-latex-suite) by artisticat1, under its MIT license. Type `mk` for a formula in a line and `dm` for one on its own lines. Inside one, `x/y` becomes a fraction, `sr` a square, `@a` an alpha, and Tab goes to the next place to fill in.

Edit Snippets in Settings opens the list of snippets, which is in the same format as the original's, so you can paste your own there.

It differs from the original in these ways:

- Formula source is always shown as written. The original can hide parts of it.
- Propo has one caret. Where a snippet repeats a place, the copies are filled in when you press Tab.
