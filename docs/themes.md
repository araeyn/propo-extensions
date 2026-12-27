A note theme changes the fonts, sizes and colors of the Markdown in your notes, and can color the page and the window around it. Choose one in Settings › Appearance under Note theme.

Propo comes with Book, Color and Typewriter, and with themes after ones for Obsidian: Border, Catppuccin, Dracula, Gruvbox, Minimal, Nord, Obsidianite, Rosé Pine, Solarized, Things, Tokyo Night and Wasp. They use the originals' colors and sizes, except where a color was too faint to read on its page. Obsidianite and Dracula had no light side to take, so theirs is Propo's. Each file names its author.

New Theme makes a CSS file with every rule in it, commented out, and opens it. Save the file and switch back to Propo to see the change. The files are in the `Themes` folder of Propo's data folder, which the Themes Folder button opens. A `.css` file you put there shows up in the list. Editing a theme that came with Propo makes your own copy of it.

```css
body { font-family: Georgia, serif; font-size: 17px; }
h1 { color: light-dark(#b4325f, #f28fad); font-size: 30px; }
code { color: purple; background: light-dark(#8a3fb014, #d3a6ee1f); }
.syntax { color: gray; }
```

## Selectors

| Selector | What it is for |
| --- | --- |
| `body` | All of the text. Its `background` is the page |
| `.window` | What is behind the sidebar and the tabs |
| `::selection` | Selected text |
| `mark` | Highlighted words, where a plugin shows them |
| `h1` to `h6`, `.heading` | One level of heading, or all of them |
| `strong`, `em`, `del` | Bold, italic and struck out text |
| `code` | Code in a line |
| `pre` | Code blocks |
| `blockquote` | Quotes |
| `a` | Links |
| `.tag` | Tags |
| `hr` | Dividing lines |
| `li::marker` | Bullets |
| `.syntax` | The Markdown marks, such as `#` and `**` |

Other selectors are ignored, so a theme made for Obsidian or a web page mostly has no effect.

## Properties

| Property | Notes |
| --- | --- |
| `color` | Hex, `rgb()`, `hsl()` or a common name |
| `background` | For `body`, `.window`, `::selection`, `mark`, `code`, `pre` and `.tag` |
| `accent-color` | On `body`: checkboxes and other marks of what is chosen |
| `caret-color` | On `body`. It is as the accent if not given |
| `font-family` | The first font in the list that is installed is used. `serif`, `monospace` and `system-ui` work too. |
| `font-size` | `px`, `pt`, `em`, `rem` or `%`. Changing it on `body` scales the headings with it. |
| `font-weight` | 100 to 900, `normal` or `bold` |
| `font-style` | `italic` or `normal` |
| `text-decoration` | `underline` or `none`, for links and headings |

For dark mode, use `light-dark(light, dark)` or `@media (prefers-color-scheme: dark)`. Only colors can differ between the two. Variables work with `var(--name)`.

The note's title and drawn formulas keep their own look. On Linux and Windows, code in a line is always the size of the text around it.
