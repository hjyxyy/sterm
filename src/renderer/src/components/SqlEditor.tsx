import React, { useEffect, useRef } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  placeholder as cmPlaceholder
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput } from '@codemirror/language'
import { autocompletion, completionKeymap } from '@codemirror/autocomplete'
import {
  sql,
  MySQL,
  PostgreSQL,
  SQLite,
  MSSQL,
  PLSQL,
  StandardSQL,
  type SQLNamespace
} from '@codemirror/lang-sql'
import { oneDark } from '@codemirror/theme-one-dark'
import type { DbEngine } from '@shared/types'

interface SqlEditorProps {
  value: string
  onChange: (value: string) => void
  onRun: (sqlToRun: string) => void
  onSelectionTextChange?: (selected: string) => void
  engine: DbEngine
  defaultSchema?: string
  schema?: SQLNamespace
  placeholder?: string
}

function getSqlDialect(engine: DbEngine) {
  switch (engine) {
    case 'mysql':
      return MySQL
    case 'postgres':
      return PostgreSQL
    case 'sqlite':
      return SQLite
    case 'mssql':
      return MSSQL
    case 'oracle':
    case 'dm':
      return PLSQL
    default:
      return StandardSQL
  }
}

const stermTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: '#0b0e14',
      fontSize: '13px',
      fontFamily: "'JetBrains Mono', Menlo, Monaco, Consolas, monospace"
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily: "'JetBrains Mono', Menlo, Monaco, Consolas, monospace"
    },
    '.cm-gutters': {
      backgroundColor: '#10141d',
      color: '#475569',
      borderRight: '1px solid #1b2230'
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#151b26',
      color: '#94a3b8'
    },
    '.cm-activeLine': {
      backgroundColor: '#151b2680'
    },
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: '#151b26',
      border: '1px solid #33415c',
      borderRadius: '6px',
      boxShadow: '0 10px 25px rgba(0,0,0,0.5)'
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: '#2563eb',
      color: '#ffffff'
    }
  },
  { dark: true }
)

export const SqlEditor: React.FC<SqlEditorProps> = ({
  value,
  onChange,
  onRun,
  onSelectionTextChange,
  engine,
  defaultSchema,
  schema,
  placeholder = '输入 SQL 语句（支持关键字高亮与表名/字段自动补全，按 ⌘/Ctrl + Enter 运行）...'
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const langCompartmentRef = useRef(new Compartment())

  const onChangeRef = useRef(onChange)
  const onRunRef = useRef(onRun)
  const onSelRef = useRef(onSelectionTextChange)
  onChangeRef.current = onChange
  onRunRef.current = onRun
  onSelRef.current = onSelectionTextChange

  useEffect(() => {
    if (!hostRef.current) return

    const runShortcut = keymap.of([
      {
        key: 'Mod-Enter',
        run: (view) => {
          const sel = view.state.selection.main
          const selectedText = sel.empty
            ? ''
            : view.state.sliceDoc(sel.from, sel.to).trim()
          const targetSql = selectedText || view.state.doc.toString()
          onRunRef.current(targetSql)
          return true
        }
      }
    ])

    const state = EditorState.create({
      doc: value,
      extensions: [
        runShortcut,
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        indentOnInput(),
        bracketMatching(),
        autocompletion({
          activateOnTyping: true,
          maxRenderedOptions: 20
        }),
        langCompartmentRef.current.of(
          engine === 'redis'
            ? []
            : sql({
                dialect: getSqlDialect(engine),
                schema,
                defaultSchema,
                upperCaseKeywords: true
              })
        ),
        oneDark,
        stermTheme,
        cmPlaceholder(placeholder),
        keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString())
          }
          if (update.selectionSet || update.docChanged) {
            const sel = update.state.selection.main
            const text = sel.empty ? '' : update.state.sliceDoc(sel.from, sel.to).trim()
            onSelRef.current?.(text)
          }
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: hostRef.current
    })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 同步外部 value 变更（如点击右键「发送到 SQL 编辑器」或 AI 填入 SQL）
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value }
      })
    }
  }, [value])

  // 动态更新 SQL 方言与当前库表 Schema 补全词库
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: langCompartmentRef.current.reconfigure(
        engine === 'redis'
          ? []
          : sql({
              dialect: getSqlDialect(engine),
              schema,
              defaultSchema,
              upperCaseKeywords: true
            })
      )
    })
  }, [engine, schema, defaultSchema])

  return <div ref={hostRef} className="h-full w-full overflow-hidden" />
}
