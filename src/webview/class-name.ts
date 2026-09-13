/**
 * Class names, ported from md-reader's src/config/class-name.ts.
 *
 * Only the prefix differs: `markdown-lens__` rather than `md-reader__`. The host
 * emits the same names for the markup it generates (code blocks, copy buttons,
 * graphviz and mermaid placeholders), so these constants must stay in step with
 * src/render/markdown.ts and src/render/graphviz.ts.
 */

const PREFIX = 'markdown-lens__'

export default {
  PREFIX,
  MD_BODY: `${PREFIX}body`,
  MD_SIDE: `${PREFIX}side`,
  MD_SIDE_ACTIVE: `${PREFIX}side-li--active`,
  MD_CONTENT: `${PREFIX}markdown-content`,
  MD_RAW: `${PREFIX}raw`,
  MD_BUTTON: `${PREFIX}btn`,
  HEAD_ANCHOR: `${PREFIX}head-anchor`,
  BUTTON_WRAP_ELE: `${PREFIX}button-wrap`,
  CODE_TOGGLE_BTN: `${PREFIX}btn--code-toggle`,
  OPEN_SOURCE_BTN: `${PREFIX}btn--open-source`,
  SIDE_EXPAND_BTN: `${PREFIX}btn--side-expand`,
  GO_TOP_BTN: `${PREFIX}btn--go-top`,
  COPY_BTN: `${PREFIX}btn--copy`,
  SCROLL_CONTAINER: `${PREFIX}scroll-container`,

  /* Pane focus: exactly one of the two panes is the active target for Ctrl+F
     and the folding shortcuts. */
  PANE_FOCUSED: `${PREFIX}pane--focused`,

  /* Outline pane shell: a fixed header above the scrolling heading list. */
  SIDE_PANE: `${PREFIX}side-pane`,
  SIDE_HEADER: `${PREFIX}side-header`,
  SIDE_HEADER_BTN: `${PREFIX}side-header-btn`,
  SIDE_HEADER_BTN_ACTIVE: `${PREFIX}side-header-btn--active`,
  SIDE_ACTIONS: `${PREFIX}side-actions`,

  /* Drag handle straddling the outline's right edge. */
  SIDE_RESIZER: `${PREFIX}side-resizer`,
  RESIZING: 'markdown-lens-resizing',

  /* Find widget, one instance per pane. */
  FIND: `${PREFIX}find`,
  FIND_INPUT: `${PREFIX}find-input`,
  FIND_COUNT: `${PREFIX}find-count`,
  FIND_BTN: `${PREFIX}find-btn`,
  FIND_MATCH: `${PREFIX}find-match`,
  FIND_MATCH_ACTIVE: `${PREFIX}find-match--active`,

  /* Explorer-style outline rows. A row is a full-width band holding a
     twistie, a label and nothing else; indentation is a spacer element rather
     than padding, so the hover band always spans the whole pane. */
  SIDE_ROW: `${PREFIX}side-row`,
  SIDE_INDENT: `${PREFIX}side-indent`,
  SIDE_LABEL: `${PREFIX}side-label`,
  SIDE_TWISTIE: `${PREFIX}side-twistie`,
  SIDE_TWISTIE_SPACER: `${PREFIX}side-twistie--spacer`,

  /* Width toggle and the font-size slider it sits beside. */
  WIDTH_BTN: `${PREFIX}btn--width`,
  FONT_SIZE_BTN: `${PREFIX}btn--font-size`,
  FONT_PANEL: `${PREFIX}font-panel`,
  FONT_SLIDER: `${PREFIX}font-slider`,
  FONT_VALUE: `${PREFIX}font-value`,
  FONT_RESET: `${PREFIX}font-reset`,

  /* Zoomable diagram popup. */
  DIAGRAM_MODAL: `${PREFIX}diagram-modal`,
  DIAGRAM_STAGE: `${PREFIX}diagram-stage`,
  DIAGRAM_TOOLBAR: `${PREFIX}diagram-toolbar`,
  DIAGRAM_BTN: `${PREFIX}diagram-btn`,
  DIAGRAM_ZOOM_LABEL: `${PREFIX}diagram-zoom`,
  DIAGRAM_DRAGGING: `${PREFIX}diagram-stage--dragging`,

  /* Folding. */
  FOLD_TOGGLE: `${PREFIX}fold-toggle`,
  /* Marks an outline row that has children. Deliberately unstyled: it is a
     behavioural flag folding.ts tests for, not a visual state - the twistie
     next to it is what the reader actually sees. */
  SIDE_BRANCH: `${PREFIX}side-branch`,
  SIDE_COLLAPSED_ITEM: `${PREFIX}side-li--collapsed`,
  SECTION_COLLAPSED: `${PREFIX}section--collapsed`,
  FOLD_ALL_BTN: `${PREFIX}btn--fold-all`,
  SIDE_COLLAPSED: 'side-collapsed',
  SIDE_EXPANDED: 'side-expanded',
  MODAL: `${PREFIX}modal`,
  ZOOM_IMAGE: `${PREFIX}zoom-image`,
  FLASH: `${PREFIX}flash`,
} as const

/** Graphviz placeholder contract, mirroring src/render/graphviz.ts. */
export const GRAPHVIZ_CLASS = `${PREFIX}graphviz`
export const GRAPHVIZ_CONTENT_CLASS = `${GRAPHVIZ_CLASS}-content`
export const GRAPHVIZ_ERROR_CLASS = `${GRAPHVIZ_CLASS}-error`
export const GRAPHVIZ_SOURCE_ATTR = 'data-graphviz-source'
export const GRAPHVIZ_STATUS_ATTR = 'data-graphviz-status'

/** Mermaid placeholder contract, mirroring src/render/graphviz.ts. */
export const MERMAID_CLASS = `${PREFIX}mermaid`
export const MERMAID_ERROR_CLASS = `${MERMAID_CLASS}-error`
export const MERMAID_SOURCE_ATTR = 'data-mermaid-source'
export const MERMAID_STATUS_ATTR = 'data-mermaid-status'

/** `data-line` stamp, mirroring src/render/source-line.ts. */
export const SOURCE_LINE_ATTR = 'data-line'
