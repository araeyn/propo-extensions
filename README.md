The plugins that can be installed from Settings › Plugins in Propo.

| Plugin | What it does |
| --- | --- |
| [Advanced Tables](advanced-tables) | Lines up the columns of tables in the note, calculates formulas under them and swaps rows and columns. |
| [Callouts and Highlights](callouts) | Colors ==highlighted words== and callouts, and writes them around the selection. |
| [Emoji Shortcodes](emoji-shortcodes) | Turns :joy: into the emoji and lists matches as you type. |
| [Focus Mode](focus-mode) | Dims everything but the paragraph, sentence or section you are in. |
| [Footnotes](footnotes) | Writes footnotes, jumps between a footnote and its note, and keeps them in order. |
| [LaTeX Suite](latex-suite) | Snippets, automatic fractions and matrix keys for math. |
| [Linter](linter) | Cleans up a note's spacing, headings, lists and punctuation by rules you choose. |
| [Natural Language Dates](natural-language-dates) | Turns words like @tomorrow or @next friday into a date. |
| [Number Headings](number-headings) | Numbers the headings of a note in outline order, such as 1.2.3. |
| [Outliner](outliner) | Moves, indents and joins list items together with everything under them. |
| [Smart Typography](smart-typography) | Turns straight quotes, dashes, dots and arrows into their proper characters as you type. |
| [Table of Contents](table-of-contents) | Writes a list of links to a note's headings between two comments, and keeps it up to date. |
| [Templates](templates) | Inserts the templates you keep in one file, with dates, the title and places to fill in. |
| [Text Format](text-format) | Commands to change the case of text, sort and join lines, and convert links. |
| [Typewriter Scroll](typewriter-scroll) | Keeps the line you write at one height of the page. |
| [Word Completion](word-completion) | Offers words from the note and from your own list as you type. |
| [Word Count](word-count) | Shows words, characters, sentences and reading time at the bottom of the page. |

LaTeX Suite is a port of [Obsidian LaTeX Suite](https://github.com/artisticat1/obsidian-latex-suite) by artisticat1, under the MIT license in its folder. The others are written for Propo, after popular ones for Obsidian.

## Changing or adding one

Each folder is a plugin. [docs/plugins.md](docs/plugins.md) explains how to write one, and [docs/themes.md](docs/themes.md) how its styles work.

1. Change the files, and raise `version` in `manifest.json`.
2. Run `python3 index.py`. It writes `index.json`, which is what Propo reads, and the table above.
3. Commit both. Propo offers the update the next time Settings › Plugins is opened, which can take five minutes as GitHub keeps files for that long.

`cases.json` lists what a plugin should do with given notes. Propo's own tests run them, and they are not downloaded with the plugin.
