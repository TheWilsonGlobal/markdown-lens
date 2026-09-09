import { describe, it, expect } from 'vitest'
import {
  isGraphvizCodeBlock,
  isMermaidCodeBlock,
  encodeGraphvizSource,
  decodeGraphvizSource,
} from '../src/render/graphviz'

describe('isGraphvizCodeBlock', () => {
  it.each(['dot', 'digraph', 'graphviz', 'DOT', ' Graphviz '])(
    'claims the %j info string regardless of body',
    info => {
      expect(isGraphvizCodeBlock(info, 'anything at all')).toBe(true)
    },
  )

  it('claims a mermaid fence whose body is DOT', () => {
    expect(isGraphvizCodeBlock('mermaid', 'digraph G { a -> b }')).toBe(true)
  })

  it('claims a mermaid fence with an unquoted graph name', () => {
    expect(isGraphvizCodeBlock('mermaid', 'graph G {\n a\n}')).toBe(true)
  })

  it('claims a mermaid fence with a quoted, space-free graph name', () => {
    expect(isGraphvizCodeBlock('mermaid', 'graph "MyGraph" {\n a\n}')).toBe(
      true,
    )
  })

  it('does NOT claim a quoted graph name containing a space', () => {
    // Ported limitation, not a port bug: the source's name character class is
    // ["\w.-]+, which excludes spaces, so this falls through to mermaid.
    expect(isGraphvizCodeBlock('mermaid', 'graph "My Graph" {\n a\n}')).toBe(
      false,
    )
  })

  it('claims a strict digraph', () => {
    expect(isGraphvizCodeBlock('mermaid', 'strict digraph { a -> b }')).toBe(
      true,
    )
  })

  it('does NOT claim a real mermaid flowchart', () => {
    const mermaid = 'graph TD;\n  A-->B;'
    expect(isGraphvizCodeBlock('mermaid', mermaid)).toBe(false)
  })

  it('does NOT claim a mermaid sequence diagram', () => {
    const mermaid = 'sequenceDiagram\n  Alice->>Bob: Hi'
    expect(isGraphvizCodeBlock('mermaid', mermaid)).toBe(false)
  })

  it('does not claim unrelated languages', () => {
    expect(isGraphvizCodeBlock('ts', 'digraph G { a -> b }')).toBe(false)
    expect(isGraphvizCodeBlock('', '')).toBe(false)
  })
})

describe('isMermaidCodeBlock', () => {
  it('is true for a real mermaid fence', () => {
    expect(isMermaidCodeBlock('mermaid', 'graph TD;\n A-->B;')).toBe(true)
  })

  it('is false for a mermaid fence containing DOT', () => {
    expect(isMermaidCodeBlock('mermaid', 'digraph G { a -> b }')).toBe(false)
  })

  it('is false for a dot fence', () => {
    expect(isMermaidCodeBlock('dot', 'digraph G { a -> b }')).toBe(false)
  })
})

describe('graphviz source encoding', () => {
  it('round-trips ASCII', () => {
    const source = 'digraph G { a -> b }'
    expect(decodeGraphvizSource(encodeGraphvizSource(source))).toBe(source)
  })

  it('round-trips multi-byte UTF-8 and newlines', () => {
    const source = 'digraph "café" {\n  a -> b // ✓ ünïcode\n}'
    expect(decodeGraphvizSource(encodeGraphvizSource(source))).toBe(source)
  })

  it('produces standard base64', () => {
    expect(encodeGraphvizSource('abc')).toBe('YWJj')
    expect(encodeGraphvizSource('ab')).toBe('YWI=')
    expect(encodeGraphvizSource('a')).toBe('YQ==')
  })
})
