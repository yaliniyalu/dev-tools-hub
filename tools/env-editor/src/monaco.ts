import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'

const scope = globalThis as typeof globalThis & {
  MonacoEnvironment?: { getWorker: () => Worker }
}
scope.MonacoEnvironment = {
  getWorker() {
    return new editorWorker()
  },
}

monaco.languages.register({ id: 'dotenv' })
monaco.languages.setMonarchTokensProvider('dotenv', {
  tokenizer: {
    root: [
      [/^\s*#.*$/, 'comment'],
      [/[ \t]*[A-Za-z_][A-Za-z0-9_]*(?=[ \t]*=)/, 'type'],
      [/=/, 'delimiter'],
      [/"/, 'string', '@string'],
      [/'/, 'string', '@single'],
      [/#.*$/, 'comment'],
    ],
    string: [
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^\\"]+/, 'string'],
    ],
    single: [
      [/'/, 'string', '@pop'],
      [/[^']+/, 'string'],
    ],
  },
})

export { monaco }
