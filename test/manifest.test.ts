/**
 * Manifest invariants.
 *
 * VS Code renders each row of the "Reopen Editor With..." picker as
 * "<customEditor.displayName> - <extension.displayName>". Both were "Markdown
 * Viewer", so the row read "Markdown Lens - Markdown Lens".
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface Manifest {
  displayName: string
  activationEvents: string[]
  contributes: {
    customEditors: {
      viewType: string
      displayName: string
      priority: string
      selector: { filenamePattern: string }[]
    }[]
  }
}

const manifest = JSON.parse(
  readFileSync(resolve(__dirname, '../package.json'), 'utf8'),
) as Manifest

describe('editor picker labels', () => {
  it('does not repeat the extension name in the picker row', () => {
    for (const editor of manifest.contributes.customEditors) {
      expect(editor.displayName).not.toBe(manifest.displayName)
    }
  })

  it('reads sensibly once VS Code joins the two names', () => {
    for (const editor of manifest.contributes.customEditors) {
      const row = `${editor.displayName} - ${manifest.displayName}`
      // No word may appear on both sides of the separator.
      const [left, right] = row.split(' - ')
      const leftWords = new Set(left!.toLowerCase().split(/\s+/))
      const repeated = right!
        .toLowerCase()
        .split(/\s+/)
        .filter(word => leftWords.has(word))
      expect(repeated, `"${row}" repeats: ${repeated.join(', ')}`).toEqual([])
    }
  })
})

/**
 * The preview is the default editor for markdown. `"option"` would silently
 * put every `.md` file back in the plain text editor, which is the whole
 * behaviour this extension exists to replace.
 */
describe('default editor registration', () => {
  const editor = manifest.contributes.customEditors[0]!

  it('claims default priority', () => {
    expect(editor.priority).toBe('default')
  })

  it('activates on the custom editor, not only on the language', () => {
    // As the default editor the file opens in a webview, so no markdown text
    // document is necessarily created and `onLanguage` may never fire.
    expect(manifest.activationEvents).toContain(
      `onCustomEditor:${editor.viewType}`,
    )
  })

  it('claims every markdown extension the extension recognises', () => {
    const patterns = editor.selector.map(s => s.filenamePattern).join(' ')
    for (const ext of ['md', 'mdx', 'mkd', 'markdown']) {
      expect(patterns, `missing .${ext}`).toContain(ext)
    }
  })
})
