/**
 * Fence renderer override, ported from md-reader's src/plugins/graphviz-block.ts.
 *
 * Installed AFTER the other plugins so that it wins over any fence rule they
 * registered: a `mermaid` fence whose body is DOT syntax is routed to Graphviz.
 * Mermaid fences that are genuinely mermaid become webview placeholders.
 */
import type MarkdownIt from 'markdown-it'
import {
  isGraphvizCodeBlock,
  isMermaidCodeBlock,
  renderGraphvizPlaceholder,
  renderMermaidPlaceholder,
} from './graphviz'

export default function GraphvizBlockPlugin(md: MarkdownIt): void {
  const fallbackFence = md.renderer.rules.fence?.bind(md.renderer.rules)

  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx]
    const info = token.info.trim()
    const code = token.content.trim()

    if (isGraphvizCodeBlock(info, code)) {
      return renderGraphvizPlaceholder(code)
    }

    if (isMermaidCodeBlock(info, code)) {
      return renderMermaidPlaceholder(code)
    }

    if (fallbackFence) {
      return fallbackFence(tokens, idx, options, env, self)
    }

    return self.renderToken(tokens, idx, options)
  }
}
