/**
 * Alert/container plugin, ported from md-reader's src/plugins/alert.ts.
 *
 * Combines GitHub-style alerts (`@mdit/plugin-alert`) with the source's set of
 * custom `:::` containers, each rendering to a themed blockquote.
 */
import type MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import { alert } from '@mdit/plugin-alert'
import mContainer from 'markdown-it-container'

/** Container name -> blockquote class, exactly as the source maps them. */
const CONTAINERS: Array<[name: string, className: string]> = [
  ['note', 'info'],
  ['info', 'info'],
  ['tips', 'tip'],
  ['tip', 'tip'],
  ['success', 'success'],
  ['warning', 'warning'],
  ['danger', 'danger'],
]

export default function AlertPlugin(md: MarkdownIt): void {
  md.use(alert, { deep: true })

  for (const [name, className] of CONTAINERS) {
    md.use(mContainer, name, {
      render(tokens: Token[], idx: number) {
        return tokens[idx].nesting === 1
          ? `<blockquote class="${className}">\n`
          : '</blockquote>\n'
      },
    })
  }
}
