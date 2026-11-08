# Change Log

All notable changes to the Markdown Lens extension are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.12.0] - 2026-09-20

### Removed

- **The floating "Open source in text editor" button.** The overlay toolbar's
  exit button is gone. The command itself is unchanged and still reachable three
  ways: the `$(go-to-file)` icon in the editor title bar, `Alt+Shift+O`, and
  "Markdown Lens: Open Source in Text Editor" in the command palette. Because
  this extension is the default `.md` editor, the route out of the preview had
  to survive; only the in-preview button was dropped.

## [0.11.0] - 2026-09-13

Security and accessibility pass over the whole extension. Two of the fixes below
correct claims the README was making that the code did not deliver.

### Security

- **A code fence's language could inject markup into the preview.** The fence
  info string is attacker-controlled text, and markdown-it delivers it through
  `unescapeAll()` — which decodes HTML entities and never re-escapes.
  Interpolated raw into `class="hljs ..."`, a quote in it closed the attribute
  and everything after it became real sibling markup. Combined with the
  `style-src 'unsafe-inline'` the policy is forced to carry, an injected
  `<style>` element then applied to the whole document:

  ````text
  ```txt"><style>body{background:red}</style>
  ````

  ...rendered as `<code class="hljs txt"><style>…</style>">`. Both the
  entity-encoded and the literal-quote forms worked. Opening a `.md` file was
  the entire interaction, and this extension is the default `.md` editor.

  Both interpolation sites now escape. The highlighted branch was safe only
  incidentally — `hljs.getLanguage()` rejects quote-bearing tokens, which is a
  third-party lookup table rather than an output encoder — so it is escaped too
  instead of depending on highlight.js internals. Five regression tests parse
  the output and assert no element was created, because a substring check passes
  on markup that still injects.

- **`script-src` no longer grants the whole workspace.** It listed the webview's
  `cspSource`, which is an _origin_ with no path component, so it matched every
  path the webview can serve — and `localResourceRoots` includes the workspace
  folder. Any `.js` file sitting beside the document, in a repository you merely
  cloned and opened, was a permitted script source. `csp.ts` and the README both
  asserted the opposite.

  Now scoped to the extension's own `dist/`, which is where the entry module and
  its code-split chunks actually live. The trailing slash is enforced in code:
  CSP path matching is a prefix match, so `.../dist` would also authorise
  `.../dist-evil.js`.

- **`frame-src 'none'` and `object-src 'none'` added.** Markdown renders with
  `html: true`, so a raw `<iframe>` or `<object>` reaches the webview verbatim,
  and neither directive reliably inherits from `default-src`.

- **Symlinks can no longer escape the allowed roots.** The containment check
  compared path _strings_, so a symlink whose name sat inside the workspace but
  whose target was elsewhere passed it. Both the target and the roots are now
  resolved with `realpath` before comparison — the roots too, because a
  workspace opened through a symlink is ordinary and comparing a resolved target
  against an unresolved root would refuse legitimate files. Resolved roots are
  cached per session; this runs for every image on every re-render.

- **Relative links and images are refused on non-`file:` documents.** `fsPath`
  is only meaningful for `file:` URIs; on an `untitled:` or `git:` document it
  yielded a bare path that `path.resolve` then anchored to the process working
  directory, somewhere inside the VS Code installation.

### Changed

- **Remote images are no longer loaded.** `img-src` allows the webview's own
  resources and `data:` URIs, but no longer bare `https:`.

  A remote image URL is a side channel: combined with the
  `style-src 'unsafe-inline'` that KaTeX and Mermaid force, an injected
  `<style>` can use attribute selectors to encode document content into a
  background-image request and send it to another origin when the document
  renders, with no interaction. `unsafe-inline` cannot be dropped, so `img-src`
  was the only lever.

  **`![](https://example.com/x.png)` now shows as a broken image.** Local
  images, `data:` URIs, math and diagrams are unaffected. This is a deliberate
  trade, and re-adding the token should be a product decision rather than a
  quiet patch.

- **Documents larger than 2 MB are not rendered.** Every update ran the full
  markdown-it pipeline and shipped the document twice over the webview channel
  (once as HTML, once as raw source for the toggle), which on a multi-megabyte
  file was enough to lock up the extension host — and the frozen UI was also the
  UI needed to escape back to the text editor. The preview now shows a notice
  naming that escape instead.

### Added

- **A way back to the text editor.** As the default `.md` editor, the only exits
  were "Reopen Editor With…" and a hand-written `workbench.editorAssociations`
  entry — both discoverable only if you already knew VS Code well. The raw
  toggle did not count: it renders the source into a non-editable `<pre>`, so it
  looked like the exit while absorbing the attempt to find one.

  Three routes now: a toolbar button in the preview, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd>,
  and **Markdown Lens: Open Source in Text Editor** in the palette. The command
  uses `vscode.openWith(uri, 'default')`; plain `vscode.open` would re-enter this
  extension's own editor and appear to do nothing. The "open preview" title-bar
  button is now hidden while the preview is active, so it no longer sits beside
  the button that leaves it.

### Fixed

- **Graphviz diagrams were invisible in dark themes.** `@viz-js/viz` emits black
  strokes and text on no background, and unlike Mermaid it is never re-rendered
  for the theme — so inline diagrams were dark-on-dark. Inline diagrams had no
  background plate at all, and the zoom popup's plate used
  `--vscode-editor-background`, which resolves _dark_ under a dark theme and so
  reproduced the exact failure the plate existed to prevent. Both now carry an
  unconditional light plate, scoped so self-theming Mermaid does not get a white
  box behind it.

- **Stale diagrams after a fast edit.** Diagram rendering is asynchronous, so a
  burst of edits could put two renders in flight and let a slow one write its
  SVGs into a DOM that had already been replaced. The host was already stamping
  every update with a monotonic version for exactly this purpose; nothing read
  it. Now checked after the await.

- **Outline twisties could not be operated from the keyboard.** They carry
  `role="button"` but only handled clicks, so they were announced as buttons
  that could not be pressed. Enter and Space now work. They stay out of the tab
  order deliberately — the row is already a link, and a second tab stop per row
  would make traversing a long document tedious.

- **The image and diagram viewers stranded keyboard focus.** Neither announced
  itself as a dialog, neither moved focus in, and neither restored it on close,
  so closing one left focus on a hidden element and the next Tab started from
  the top of the document. Both are now `role="dialog"` with focus moved in and
  handed back.

- **Copy confirmation was invisible to screen readers.** Both icons in the copy
  button are `aria-hidden`, so the tick that replaced the clipboard changed
  nothing in the accessibility tree. The button's accessible name now swaps to
  "Copied" and back.

- **`pnpm test:unit` passed on a broken checkout.** Two suites assert against
  the _compiled_ stylesheet, because CSS ordering bugs only exist after
  bundling. Without a build, 45 tests failed — so the script now builds first.

### Documentation

- The README's Security section described `script-src` as scoped by
  `localResourceRoots` and the nonce as per-render. Both were wrong: the
  host-source was the bare origin (see above), and the nonce is per _session_ —
  the shell HTML is built once when a preview opens, and updates post messages
  into that document rather than rebuilding it. Corrected, along with the
  matching docstring in `panel.ts`.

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

  | Renderer                    | Cluster drift | Diagram width |
  | --------------------------- | ------------- | ------------- |
  | dagre (the silent fallback) | 1243 px       | 2396 px       |
  | elk (now registered)        | **0 px**      | **1012 px**   |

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
