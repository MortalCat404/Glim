import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { useLayoutEffect, useRef } from 'react'
import { useMotionCopy } from './copy.js'

const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.tagName, tags.typeName], color: 'var(--brand-fg)' },
  { tag: [tags.string, tags.number, tags.bool], color: 'var(--accent-fg)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--text-2)' },
  { tag: tags.comment, color: 'var(--text-2)', fontStyle: 'italic' },
])

export function editorState(doc: string, onChange: (code: string) => void) {
  return EditorState.create({ doc, extensions: [
    lineNumbers(), history(), bracketMatching(), highlightActiveLine(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    javascript({ typescript: true, jsx: true }), syntaxHighlighting(colors),
    EditorView.theme({
      '&': { height: '100%', color: 'var(--text)', backgroundColor: 'var(--bg-2)' },
      '.cm-scroller': { overflow: 'auto', font: '13px/1.65 var(--mono)' },
      '.cm-content': { caretColor: 'var(--brand-fg)', paddingBlock: '12px' },
      '.cm-gutters': { background: 'var(--surface)', color: 'var(--text-3)', borderColor: 'var(--line-2)' },
      '.cm-activeLine': { background: 'var(--brand-soft)' },
      '&.cm-focused': { outline: '1px solid var(--brand-fg)', outlineOffset: '-1px' },
    }),
    EditorView.updateListener.of(update => {
      if (update.docChanged) onChange(update.state.doc.toString())
    }),
  ] })
}

export function MotionCodeEditor({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { editor } = useMotionCopy()
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const change = useRef(onChange)
  const initial = useRef(value)
  useLayoutEffect(() => { change.current = onChange }, [onChange])
  useLayoutEffect(() => {
    const instance = new EditorView({
      parent: host.current!, state: editorState(initial.current, code => change.current(code)),
    })
    view.current = instance
    return () => { instance.destroy(); view.current = null }
  }, [])
  useLayoutEffect(() => {
    const instance = view.current!
    instance.contentDOM.setAttribute('aria-label', editor)
    if (instance.state.doc.toString() !== value) {
      instance.dispatch({ changes: { from: 0, to: instance.state.doc.length, insert: value } })
    }
  }, [value, editor])
  return <div className="ms-editor" ref={host} />
}
