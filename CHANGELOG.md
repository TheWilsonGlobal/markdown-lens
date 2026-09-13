# Change Log

All notable changes to the Markdown Lens extension are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.10.0] - 2026-09-12

### Added

- **Mermaid `layout: elk` now works.** Elk is a separate plugin
  (`@mermaid-js/layout-elk`), not part of mermaid core, and it was never
  registered — so every diagram whose frontmatter asked for `layout: elk`
  silently fell back to dagre. No error, no warning, just a different and
  usually much wider layout, which made the failure easy to misread as the
  diagram's own fault.

  Measured on a four-cluster flowchart with nested subgraphs, comparing the
  horizontal centres of the top-level clusters:

  | Renderer                  | Cluster drift | Diagram width |
  | ------------------------- | ------------- | ------------- |
  | dagre (the silent fallback) | 1243 px     | 2396 px       |
  | elk (now registered)      | **0 px**      | **1012 px**   |

  Pinned to `0.2.3`: the current `1.0.0` requires mermaid `^12`, and this
  extension is on `11.17.2`. The loader is registered once, beside the mermaid
  import in `src/webview/diagrams.ts`, and elkjs stays a lazy chunk so diagrams
  that do not ask for elk pay nothing for it.

### Changed

- **Fenced code blocks now match VS Code's built-in Markdown preview.** They
  previously rendered as a bare tinted panel, which disappeared into the page
  under themes whose `textCodeBlock-background` sits close to the editor
  background. Ported the built-in preview's own values from
  `markdown-language-features/media/markdown.css`:

  | Property        | Was              | Now                       |
  | --------------- | ---------------- | ------------------------- |
  | Border          | none             | `1px solid` widget border |
  | Border radius   | `6px`            | `3px`                     |
  | Code foreground | inherited        | `editor-foreground`       |
  | Tab size        | `8` (UA default) | `4`                       |

  Syntax highlighting is unaffected: the highlight.js themes are scoped
  `:root[data-theme] .hljs`, which outranks the new foreground rule, so only
  unhighlighted blocks pick it up.

### Fixed

- **Fenced code blocks no longer render as two nested boxes.** The highlight.js
  themes set `padding: 1em` and their own `background` on the `<code>` element
  via `:root[data-theme="dark"] pre code.hljs` — specificity (0,2,2), which
  outranked the stylesheet's existing `pre code { padding: 0; background:
transparent }` at (0,1,2). The theme's box was therefore painted inside the
  `<pre>`'s own padding and background, showing a visible inner frame in a
  different shade.

  The `<pre>` now owns padding and background outright and the `<code>` carries
  only highlight colours, so a block is a single flat panel.

## [0.9.0] - 2026-09-09

### Changed

- **Renamed to Markdown Lens** (was "Markdown Viewer"). The old name collided
  with several published extensions and sat one character from its own sibling
  project, `md-reader`, which this was ported from.

  Every `md-viewer.*` identifier is now `markdown-lens.*`. This is **breaking
  for existing settings and keybindings** — the old names are not aliased:

  | Old                   | New                       |
  | --------------------- | ------------------------- |
  | `md-viewer.<setting>` | `markdown-lens.<setting>` |
  | `md-viewer.<command>` | `markdown-lens.<command>` |
  | `md-viewer.editor`    | `markdown-lens.editor`    |

  If you pinned the editor with `workbench.editorAssociations`, update the
  view type there too. Settings under the old section are simply ignored;
  rename the keys in your `settings.json` to carry them over.

- **The rendered preview is now the default editor for Markdown files.** The
  custom editor moved from `"priority": "option"` to `"priority": "default"`,
  so opening a `.md` file from the Explorer shows the rendered document instead
  of the source text.

  This is a preference, not a seizure. The source is still one **Reopen Editor
  With… → Text Editor** away, and an explicit editor association always wins:

  ```jsonc
  {
    "workbench.editorAssociations": {
      "*.md": "default",
    },
  }
  ```

  Note that VS Code resolves ties between two `default` custom editors by
  registration order, so another Markdown custom editor may still take
  precedence.

## [0.8.0] - 2026-09-06

### Added

- The outline sidebar is resizable. Drag the handle on its right edge, or focus
  it and use the arrow keys (Shift for a larger step, Home/End for the limits).
  Double-click resets it to the default width. The chosen width is remembered
  with the rest of the preview's state.

### Changed

- The outline header's fold-all control is now a proper collapse-all /
  expand-all icon instead of a `+` / `-` character, which sat on the font
  baseline rather than the button's optical centre and never lined up with the
  magnifier beside it. The find magnifier was redrawn on the same 16px grid.
- The find toggle now looks pressed while the find box is open, so the box
  below it is visibly tied to the button that opened it.
- The outline header stacks its rows explicitly: the action buttons on top, the
  find box directly beneath them. It reached that layout before by giving the
  find box a `100%` flex basis in a wrapping row, which made the ordering a
  side effect of a basis value rather than something the stylesheet stated.

## [0.7.1] - 2026-09-06

### Fixed

- In-page anchor links now resolve. A hand-written table of contents inside a
  document carries GitHub's heading slug, while the preview assigns
  md-reader's percent-encoded one, so clicking such a link silently scrolled
  nowhere. Anchors are now matched against the assigned id, its decoded form,
  and the GitHub slug.
- Anchors to headings containing non-ASCII text. The click handler decoded the
  fragment before lookup while ids are stored encoded, so `#caf%C3%A9` searched
  for `café` and missed the heading it was generated for.

## [0.1.0] - 2026-09-05

### Added

- Initial port of the md-reader browser extension to a VS Code webview.
- markdown-it pipeline with `html`, `linkify` (fuzzy email), `xhtmlOut` and
  `typographer` enabled, and multi-markdown tables always on.
- 13 toggleable plugins: Emoji, Sup, Sub, TOC, Ins, Mark, Katex, Mermaid, Abbr,
  Deflist, Footnote, TaskLists, Alert.
- Alert plugin supporting GitHub `> [!NOTE]` alerts and `:::note` / `:::info` /
  `:::tips` / `:::tip` / `:::success` / `:::warning` / `:::danger` containers.
- Graphviz rendering, including automatic detection of DOT syntax inside
  ` ```mermaid ` fences.
- Syntax highlighting via highlight.js with a per-block copy button.
- `CustomTextEditorProvider` registered with `"priority": "option"` for `.md`,
  `.mdx`, `.mkd` and `.markdown`.
- Commands `openPreview`, `openPreviewToSide`, `toggleSide`, `toggleCentered`
  and `toggleTheme`, with keybindings scoped to a focused preview.
- Editor title-bar button for Markdown files.
- Live re-render on document change, debounced 300ms (no polling).
- Local image resolution through `asWebviewUri`, applied over the token stream.
- Link handling: anchors scroll in place, relative Markdown opens a new
  preview, external links open in the system browser.
- Settings `enabledPlugins`, `theme`, `centered`, `hideSidebar` and
  `scrollSync`, all applied live.
- Strict CSP with a per-render nonce, `default-src 'none'`, and no
  `unsafe-eval`.
- CSP relaxations, each forced by a dependency: `style-src` includes
  `'unsafe-inline'` because KaTeX and Mermaid emit inline styles at runtime with
  no nonce hook, and `script-src` includes `'wasm-unsafe-eval'` because Graphviz
  rendering uses the `@viz-js/viz` WebAssembly build, whose
  `WebAssembly.instantiate()` call a nonce and host-source do not authorise.
  `'wasm-unsafe-eval'` permits WebAssembly compilation only - it does not enable
  `eval` or `new Function`, and bare `'unsafe-eval'` is not granted.
