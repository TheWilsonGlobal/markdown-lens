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
    commands: { command: string; title: string; icon?: unknown }[]
    menus: {
      'editor/title': { command: string; when?: string; group?: string }[]
      commandPalette: { command: string; when?: string }[]
    }
    keybindings: { command: string; key: string; when?: string }[]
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

/**
 * Because this extension registers as the DEFAULT markdown editor, opening any
 * .md file lands in a webview. If the only routes back to an editable buffer are
 * "Reopen Editor With..." and a hand-written editorAssociations entry, a user
 * who does not already know VS Code well cannot edit their own file.
 *
 * The webview's raw toggle does NOT satisfy this: it renders the source into a
 * non-editable <pre>, so it looks like the exit while absorbing the attempt to
 * find one. The escape therefore has to be a real command, and it has to be
 * reachable without the command palette.
 */
describe('escape hatch back to the text editor', () => {
  const OPEN_SOURCE = 'markdown-lens.openSource'
  const editor = manifest.contributes.customEditors[0]!

  it('contributes an open-source command', () => {
    const command = manifest.contributes.commands.find(
      entry => entry.command === OPEN_SOURCE,
    )
    expect(command, 'no openSource command contributed').toBeDefined()
    expect(command?.title).toMatch(/text editor/i)
  })

  it('puts it in the editor title bar, so it is visible without the palette', () => {
    const item = manifest.contributes.menus['editor/title'].find(
      entry => entry.command === OPEN_SOURCE,
    )
    expect(item, 'openSource missing from editor/title').toBeDefined()
    expect(item?.group).toBe('navigation')
  })

  it('shows it only while our custom editor is the active one', () => {
    const item = manifest.contributes.menus['editor/title'].find(
      entry => entry.command === OPEN_SOURCE,
    )
    expect(item?.when).toBe(`activeCustomEditorId == ${editor.viewType}`)
  })

  it('does not offer "open preview" while already in the preview', () => {
    // Otherwise the title bar shows a button that re-opens the view the user is
    // already looking at, right next to the one that leaves it.
    const preview = manifest.contributes.menus['editor/title'].find(
      entry => entry.command === 'markdown-lens.openPreview',
    )
    expect(preview?.when).toContain(
      `activeCustomEditorId != ${editor.viewType}`,
    )
  })

  it('binds a key to it', () => {
    const binding = manifest.contributes.keybindings.find(
      entry => entry.command === OPEN_SOURCE,
    )
    expect(binding, 'no keybinding for openSource').toBeDefined()
    expect(binding?.when).toBe('markdown-lens.focus')
  })

  it('gives every keybinding a distinct chord', () => {
    const keys = manifest.contributes.keybindings.map(entry =>
      entry.key.toLowerCase(),
    )
    expect(
      new Set(keys).size,
      `duplicate keybinding in ${keys.join(', ')}`,
    ).toBe(keys.length)
  })
})
