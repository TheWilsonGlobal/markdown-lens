import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import { render, initRender, MD_PLUGINS } from '../src/render/markdown'

describe('render pipeline', () => {
  it('renders headings without ids or anchors (the webview injects those)', () => {
    const html = render('# Hello World\n')
    expect(html).toContain('<h1')
    expect(html).not.toContain('id="hello-world"')
    expect(html).not.toContain('markdown-lens__head-anchor')
  })

  it('stamps data-line on top-level blocks', () => {
    const html = render('# Title\n\nA paragraph.\n\n- item\n')
    expect(html).toContain('data-line="0"')
    expect(html).toContain('data-line="2"')
    expect(html).toContain('data-line="4"')
  })

  it('strips frontmatter before rendering', () => {
    const html = render('---\ntitle: T\n---\n# Body\n')
    expect(html).toContain('Body')
    expect(html).not.toContain('title: T')
  })

  it('emits the code block contract with the copy button inside the pre', () => {
    const html = render('```js\nconst a = 1\n```\n')
    expect(html).toContain('<pre class="hljs-pre markdown-lens__code-block"')
    expect(html).toContain('<code class="hljs" lang="js">')
    expect(html).toContain('markdown-lens__btn--copy')
    // the button must close before the </pre>
    expect(html.indexOf('</button>')).toBeLessThan(html.indexOf('</pre>'))
  })

  it('highlights unknown languages without throwing', () => {
    const html = render('```notalanguage\nplain text\n```\n')
    expect(html).toContain('markdown-lens__code-block')
    expect(html).toContain('plain text')
  })

  it('linkifies bare urls and emails', () => {
    const html = render('Visit https://example.com or mail a@b.com\n')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('mailto:a@b.com')
  })

  it('applies typographer', () => {
    expect(render('a -- b\n')).toContain('–')
  })

  it('closes void elements XHTML-style (xhtmlOut)', () => {
    // two trailing spaces = a markdown hard break
    expect(render('line  \nbreak\n')).toContain('<br />')
    // the data-line rule must insert before the self-closing slash
    expect(render('text\n\n---\n\nmore\n')).toContain('<hr data-line="2" />')
  })

  it('does not convert single newlines to breaks (breaks:false)', () => {
    const html = render('one\ntwo\n')
    expect(html).not.toContain('<br')
  })

  it('renders multimd tables even with no plugins enabled', () => {
    const html = render('| a | b |\n|---|---|\n| 1 | 2 |\n', { plugins: [] })
    expect(html).toContain('<table')
    expect(html).toContain('<td>1</td>')
  })

  it('renders raw HTML (html:true)', () => {
    const html = render('<div class="x">hi</div>\n')
    expect(html).toContain('<div class="x"')
    expect(html).toContain('hi</div>')
  })
})

describe('plugins', () => {
  it('exposes exactly the 13 source plugins', () => {
    expect(MD_PLUGINS).toHaveLength(13)
    expect([...MD_PLUGINS]).toEqual([
      'Emoji',
      'Sup',
      'Sub',
      'TOC',
      'Ins',
      'Mark',
      'Katex',
      'Mermaid',
      'Abbr',
      'Deflist',
      'Footnote',
      'TaskLists',
      'Alert',
    ])
  })

  it('renders sub/sup/ins/mark when enabled', () => {
    const html = render('H~2~O x^2^ ++ins++ ==mark==\n')
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<sup>2</sup>')
    expect(html).toContain('<ins>ins</ins>')
    expect(html).toContain('<mark>mark</mark>')
  })

  it('leaves sub/sup markup alone when the plugins are disabled', () => {
    const html = render('H~2~O\n', { plugins: [] })
    expect(html).not.toContain('<sub>')
  })

  it('renders task lists', () => {
    const html = render('- [x] done\n- [ ] todo\n')
    expect(html).toContain('type="checkbox"')
  })

  it('renders footnotes', () => {
    const html = render('Text[^1]\n\n[^1]: Note\n')
    expect(html).toContain('footnote')
  })

  it('renders emoji shortcodes', () => {
    expect(render('hello :smile:\n')).toContain('😄')
  })

  it('renders katex math', () => {
    const html = render('$E = mc^2$\n')
    expect(html).toContain('katex')
  })

  it('renders alert containers as themed blockquotes', () => {
    const html = render(':::warning\nBe careful\n:::\n')
    expect(html).toContain('<blockquote class="warning">')
  })

  it('renders GitHub-style alerts', () => {
    const html = render('> [!NOTE]\n> Something\n')
    expect(html).toContain('markdown-alert')
  })
})

describe('mermaid and graphviz fences', () => {
  it('routes a mermaid fence containing DOT to graphviz', () => {
    const html = render('```mermaid\ndigraph G { a -> b }\n```\n')
    expect(html).toContain('markdown-lens__graphviz')
    expect(html).toContain('data-graphviz-source=')
    expect(html).toContain('data-graphviz-status="pending"')
  })

  it('leaves a real mermaid fence as a mermaid placeholder', () => {
    const html = render('```mermaid\ngraph TD;\n A-->B;\n```\n')
    expect(html).toContain('class="mermaid')
    expect(html).not.toContain('markdown-lens__graphviz')
  })

  it('routes an explicit dot fence to graphviz', () => {
    const html = render('```dot\ndigraph G { a -> b }\n```\n')
    expect(html).toContain('markdown-lens__graphviz')
  })

  it('falls back to a normal code block when Mermaid is disabled', () => {
    const plugins = MD_PLUGINS.filter(name => name !== 'Mermaid')
    const html = render('```mermaid\ngraph TD;\n A-->B;\n```\n', { plugins })
    // graphviz-block is only installed when Mermaid is enabled, matching source
    expect(html).not.toContain('markdown-lens__graphviz')
    expect(html).toContain('markdown-lens__code-block')
  })
})

describe('local resource rewriting', () => {
  const env = {
    resolveResource: (ref: string) => `https://webview.test/${ref}`,
  }

  it('rewrites relative image sources', () => {
    const html = render('![alt](./img/pic.png)\n', {}, env)
    expect(html).toContain('src="https://webview.test/./img/pic.png"')
    expect(html).toContain('data-original-src="./img/pic.png"')
  })

  it('leaves absolute and data urls alone', () => {
    const html = render(
      '![a](https://example.com/x.png)\n\n![b](data:image/png;base64,AAA)\n',
      {},
      env,
    )
    expect(html).toContain('src="https://example.com/x.png"')
    expect(html).toContain('src="data:image/png;base64,AAA"')
  })

  it('rewrites images inside raw HTML blocks', () => {
    const html = render('<p><img src="local.png" /></p>\n', {}, env)
    expect(html).toContain('src="https://webview.test/local.png"')
  })

  it('does not rewrite anything without a resolver', () => {
    expect(render('![alt](./img/pic.png)\n')).toContain('src="./img/pic.png"')
  })
})

describe('initRender', () => {
  it('returns a reusable instance', () => {
    const md = initRender({ plugins: [] })
    expect(md.render('# a\n')).toContain('<h1')
    expect(md.render('# b\n')).toContain('<h1')
  })
})

/**
 * The fence info string is attacker-controlled text from the document, and
 * markdown-it delivers it via unescapeAll() - which decodes entities and never
 * re-escapes. Interpolated raw into `class="hljs ..."` it closes the attribute
 * and the remainder becomes real sibling markup; with `style-src
 * 'unsafe-inline'` an injected <style> then applies to the whole preview.
 *
 * These assertions are structural rather than textual: parsing the output and
 * counting elements is what actually distinguishes "escaped into an attribute"
 * from "escaped out of one". A substring check would pass on markup that still
 * injects.
 */
describe('fence info string cannot break out of the class attribute', () => {
  const parse = (html: string): Document =>
    new JSDOM(`<body>${html}</body>`).window.document

  it('neutralises a literal quote in an unknown language', () => {
    const doc = parse(
      render('```txt"><style>body{background:red}</style>\nhello\n```\n'),
    )
    expect(doc.querySelector('style')).toBeNull()
    expect(doc.querySelectorAll('pre')).toHaveLength(1)
  })

  it('neutralises the entity-encoded form, which unescapeAll decodes', () => {
    const doc = parse(
      render('```txt&quot;&gt;&lt;style&gt;body{}&lt;/style&gt;\nhello\n```\n'),
    )
    expect(doc.querySelector('style')).toBeNull()
  })

  it('neutralises a payload that starts with a real language name', () => {
    // `js"><style>x</style>` is not a language hljs.getLanguage() accepts, so
    // it falls through to the unhighlighted branch - the one that injects.
    const doc = parse(render('```js"><style>x</style>\nhello\n```\n'))
    expect(doc.querySelector('style')).toBeNull()
  })

  it('keeps the payload inside the class attribute, not the document', () => {
    const doc = parse(render('```txt"><style>x</style>\nhello\n```\n'))
    const code = doc.querySelector('code')
    expect(code).not.toBeNull()
    expect(code?.className).toContain('<style>')
    expect(code?.children).toHaveLength(0)
  })

  it('still emits the ordinary class for a benign info string', () => {
    const doc = parse(render('```notalanguage\nplain text\n```\n'))
    expect(doc.querySelector('code')?.className).toBe('hljs notalanguage')
  })
})
