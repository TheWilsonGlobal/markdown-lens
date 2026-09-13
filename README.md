# Markdown Lens

A rich Markdown reading surface for VS Code: KaTeX math, Mermaid and Graphviz
diagrams, an outline with scroll-spy, find and folding — and it opens as the
default editor for `.md`, not a pane beside it.

A port of the [md-reader](https://md-reader.github.io) browser extension to a
VS Code webview.

## Features

- **Full markdown-it pipeline** — HTML, linkify (including fuzzy email), smart
  typography, XHTML output, and multi-markdown tables.
- **13 toggleable plugins** — Emoji, Sup, Sub, TOC, Ins, Mark, KaTeX, Mermaid,
  Abbr, Deflist, Footnote, TaskLists and Alert (GitHub `> [!NOTE]` alerts plus
  `:::note` / `:::tip` / `:::warning` / `:::danger` containers).
- **Syntax highlighting** via highlight.js, with a copy button on every block.
- **Mermaid and Graphviz diagrams**, rendered in the webview. A ` ```mermaid `
  fence whose body is actually DOT syntax is routed to Graphviz automatically.
- **Outline sidebar** with scroll-spy, and `#` anchors on every heading.
- **Scroll sync** between the source editor and the preview, both directions.
- **Live preview** — re-renders as you type, debounced, with no polling.
- **Local images** resolved relative to the document, including inside raw HTML.
- **Theme aware** — follows your VS Code colour theme by default.

## Install

```sh
pnpm install
pnpm build
```

Then press <kbd>F5</kbd> in VS Code to launch an Extension Development Host, or
package a `.vsix`:

```sh
pnpm package
```

## Usage

- Click the preview icon in the editor title bar of any Markdown file, or run
  **Markdown Lens: Open Preview** from the Command Palette.
- **Opening a Markdown file shows the rendered preview by default.** The custom
  editor is registered with `"priority": "default"`, so it is what you get when
  you click a `.md` file in the Explorer.
- To get back to the source for one file, click the **Open source in text
  editor** button in the preview's toolbar, press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd>,
  or run **Markdown Lens: Open Source in Text Editor**. (**View: Reopen Editor
  With… → Text Editor** also works.)
- To go back to the text editor permanently, set an editor association in your
  `settings.json`:

  ```jsonc
  {
    "workbench.editorAssociations": {
      "*.md": "default", // "default" here means VS Code's text editor
    },
  }
  ```

  A `"priority": "default"` custom editor is a _preference_, not a seizure —
  this setting always wins over it.

- **Documents larger than 2 MB are not rendered.** Every update runs the full
  markdown-it pipeline and ships the document over the webview channel twice
  (once as HTML, once as the raw source for the toggle), which on a very large
  file is enough to lock up the editor. The preview shows a notice pointing at
  the text editor instead.

## Settings

| Setting                        | Type                          | Default  | Description                                                                                                                                                             |
| ------------------------------ | ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdown-lens.enabledPlugins` | `string[]`                    | all 13   | Which markdown-it plugins to enable. Valid names: `Emoji`, `Sup`, `Sub`, `TOC`, `Ins`, `Mark`, `Katex`, `Mermaid`, `Abbr`, `Deflist`, `Footnote`, `TaskLists`, `Alert`. |
| `markdown-lens.theme`          | `"auto" \| "light" \| "dark"` | `"auto"` | Preview colour theme. `auto` follows the active VS Code theme, mapping Dark and High Contrast to dark.                                                                  |
| `markdown-lens.centered`       | `boolean`                     | `true`   | Constrain the document to a centered, readable column.                                                                                                                  |
| `markdown-lens.hideSidebar`    | `boolean`                     | `false`  | Start with the outline sidebar collapsed.                                                                                                                               |
| `markdown-lens.scrollSync`     | `boolean`                     | `true`   | Keep the editor and preview scrolled together.                                                                                                                          |

All settings apply live — no window reload required.

## Keybindings

These are active only while a Markdown Lens webview has focus.

| Command                           | Keybinding                                   | Description                                  |
| --------------------------------- | -------------------------------------------- | -------------------------------------------- |
| `markdown-lens.openPreview`       | —                                            | Open the preview beside the active editor.   |
| `markdown-lens.openPreviewToSide` | —                                            | Open the preview in the side column.         |
| `markdown-lens.openSource`        | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> | Leave the preview and edit the file as text. |
| `markdown-lens.toggleSide`        | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> | Show/hide the outline sidebar.               |
| `markdown-lens.toggleCentered`    | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> | Toggle the centered column layout.           |
| `markdown-lens.toggleTheme`       | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> | Cycle the preview theme.                     |

## How this differs from the built-in preview

VS Code ships a Markdown preview already. This extension differs in several
deliberate ways:

- **More markdown syntax out of the box.** The built-in preview supports
  CommonMark plus GFM tables and task lists. This one adds KaTeX math,
  footnotes, definition lists, abbreviations, subscript/superscript, insert and
  mark, emoji shortcodes, an auto-generated `[[toc]]`, and both GitHub alerts
  and `:::` containers — with no extra extensions to install.
- **Diagrams without a plugin.** Mermaid and Graphviz/DOT fences render
  directly. The built-in preview shows them as plain code blocks.
- **DOT-in-mermaid detection.** A ` ```mermaid ` fence containing DOT syntax is
  detected and rendered with Graphviz instead of failing in Mermaid. This
  behaviour is inherited from md-reader.
- **An outline sidebar** with scroll-spy highlighting, rather than relying on
  the editor's Outline view.
- **A different rendering surface.** This is a full custom webview with its own
  layout, typography and toolbar, and it _replaces_ the text editor as the
  default way a Markdown file opens rather than only sitting beside it.
- **Per-block copy buttons** on every code fence.

If you only need CommonMark, the built-in preview is lighter and better
integrated. This extension is for documents that lean on math, diagrams and
richer markdown extensions.

## Security

The webview runs under a strict Content Security Policy with a nonce generated
from `crypto.randomBytes`. The nonce is per **webview session** — the shell HTML
is built once when a preview opens, and updates post messages into that document
rather than rebuilding it. `default-src` is `'none'` and there is **no
`unsafe-eval`**, so no string can be turned into executable JavaScript.

`script-src` lists the nonce plus a host-source scoped to the extension's own
`dist/` directory. The bundle is code-split, so its entry begins with a _static_
chunk import that carries no nonce; `'strict-dynamic'` cannot cover a static
import specifier and would additionally disable host-source matching, leaving
the preview blank.

The host-source is deliberately **not** the webview's bare `cspSource`.
`cspSource` is an origin with no path component, so it matches every path the
webview can serve — and `localResourceRoots` includes the whole workspace
folder. Naming it in `script-src` would make any `.js` file sitting beside the
document, in a repository you merely cloned and opened, a permitted script
source. Scoping to `dist/` keeps the workspace out of `script-src` entirely.
Because `script-src` carries neither `unsafe-inline` nor `unsafe-eval`, inline
script injected into rendered markdown cannot execute either.

`frame-src` and `object-src` are `'none'`: markdown is rendered with
`html: true`, so a raw `<iframe>` or `<object>` in a document reaches the
webview verbatim, and neither directive reliably inherits from `default-src`.

Two relaxations are required, both forced by dependencies:

**`style-src` includes `'unsafe-inline'`.** Both KaTeX and Mermaid generate
inline `style` attributes on the nodes they create, and Mermaid injects a
`<style>` element per diagram. Neither library offers a nonce hook for the
styles it generates at runtime, so nonce-only `style-src` would break math and
diagram rendering.

**`script-src` includes `'wasm-unsafe-eval'`.** Graphviz rendering uses
`@viz-js/viz`, which is an Emscripten/WebAssembly build; `WebAssembly.instantiate()`
is refused unless the policy names a source for it, and neither the nonce nor
a host-source grants it. Without this token every ` ```graphviz ` block fails at
runtime with a `CompileError` and produces no SVG. `'wasm-unsafe-eval'` is
strictly narrower than `'unsafe-eval'`: it permits WebAssembly compilation only,
and does not enable `eval` or `new Function`.

### Remote images are not loaded

`img-src` allows the webview's own resources and `data:` URIs, but **not**
arbitrary `https:`. A remote image URL is a side channel: combined with the
`style-src 'unsafe-inline'` above — which KaTeX and Mermaid force, and which
cannot be dropped — an injected `<style>` can use attribute selectors to encode
document content into a background-image request and send it to another origin
when the document renders, with no interaction from you.

The practical effect is that `![](https://example.com/x.png)` shows as a broken
image. Local images, `data:` URIs, math and diagrams are unaffected. This is a
deliberate trade rather than an oversight.

`'wasm-unsafe-eval'` is strictly narrower than `'unsafe-eval'`: it permits
**WebAssembly compilation and instantiation only**. It does **not** enable
`eval`, `new Function`, or any other string-to-JavaScript execution, and bare
`'unsafe-eval'` remains absent from the policy. Scripts stay nonce-restricted,
which is where the meaningful risk lies.

`localResourceRoots` is limited to the extension's `media/` and `dist/`
directories plus the document's workspace folder (or, for a file opened outside
a workspace, only that file's own directory). Local references that resolve
outside those roots are left unrewritten rather than being exposed.

Links clicked in the preview are mediated by the host, never navigated by the
webview. Only `http:`, `https:` and `mailto:` are handed to the system handler

- an allow-list, so `javascript:`, `command:`, `data:` and `file:` are refused
  rather than reaching VS Code's URI handler inside the host process. Relative
  links are percent-decoded first and then required to resolve inside the allowed
  roots, which gates both the nested preview and `vscode.open`. Refused links are
  reported in the "Markdown Lens" output channel.

## Architecture

```
src/
  extension.ts          activate(), command registration
  config.ts             markdown-lens.* settings reader
  preview/
    panel.ts            webview lifecycle, CSP + nonce, asWebviewUri rewriting
    custom-editor.ts    CustomTextEditorProvider (priority: default)
    messages.ts         host <-> webview message contract (shared by both bundles)
    theme.ts            auto/light/dark resolution
  render/               PURE - no vscode imports, unit tested directly
    markdown.ts         the markdown-it pipeline
    graphviz.ts         DOT detection + placeholder encoding
    graphviz-block.ts   fence override (installed last)
    alert.ts            alert/container plugin
    source-line.ts      data-line stamping for scroll sync
    resource-uri.ts     local image rewriting over the token stream
    slug.ts             heading slug algorithm (shared with the webview)
  webview/              the webview client bundle
```

`src/render/**` is deliberately free of `vscode` imports so it can be unit
tested in plain Node and bundled into the browser-side webview.

## Development

```sh
pnpm build     # both bundles, production
pnpm watch     # rebuild on change
pnpm compile   # typecheck only
pnpm lint      # eslint
pnpm format    # prettier
pnpm test      # vitest
```

## License

MIT
