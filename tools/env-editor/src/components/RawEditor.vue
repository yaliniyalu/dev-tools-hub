<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { analyzeSource } from '../lib/analyze.ts'
import { monaco } from '../monaco.ts'

const props = defineProps<{ modelValue: string; dark: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()
const host = ref<HTMLElement | null>(null)
let editor: monaco.editor.IStandaloneCodeEditor | null = null
let applying = false

const exposed = {
  layout() {
    editor?.layout()
  },
}
defineExpose(exposed)

function markers() {
  const model = editor?.getModel()
  if (!model) return
  const analysis = analyzeSource(props.modelValue)
  const next: monaco.editor.IMarkerData[] = []
  for (const error of analysis.errors) {
    next.push({
      severity: monaco.MarkerSeverity.Error,
      message: error.message,
      startLineNumber: error.line,
      startColumn: 1,
      endLineNumber: error.line,
      endColumn: 200,
    })
  }
  for (const duplicate of analysis.duplicates) {
    for (const line of duplicate.lines) {
      next.push({
        severity: monaco.MarkerSeverity.Warning,
        message: `${duplicate.name} is duplicated.`,
        startLineNumber: line,
        startColumn: 1,
        endLineNumber: line,
        endColumn: 200,
      })
    }
  }
  monaco.editor.setModelMarkers(model, 'dotenv', next)
}

onMounted(() => {
  if (!host.value) return
  editor = monaco.editor.create(host.value, {
    value: props.modelValue,
    language: 'dotenv',
    theme: props.dark ? 'vs-dark' : 'vs',
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: window.matchMedia('(pointer: coarse)').matches ? 16 : 13,
    fontFamily: 'ui-monospace, Cascadia Code, Consolas, monospace',
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    tabSize: 2,
    unusualLineTerminators: 'off',
    padding: { top: 12, bottom: 12 },
  })
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    window.dispatchEvent(new CustomEvent('env-editor-save'))
  })
  editor.onDidChangeModelContent(() => {
    if (applying || !editor) return
    emit('update:modelValue', editor.getValue())
  })
  markers()
})

watch(() => props.modelValue, (value) => {
  if (!editor || value === editor.getValue()) {
    markers()
    return
  }
  const model = editor.getModel()
  if (!model) return
  applying = true
  editor.executeEdits('sync', [{ range: model.getFullModelRange(), text: value }])
  applying = false
  markers()
})

watch(() => props.dark, (dark) => {
  monaco.editor.setTheme(dark ? 'vs-dark' : 'vs')
})

onBeforeUnmount(() => {
  const model = editor?.getModel()
  editor?.setModel(null)
  editor?.dispose()
  model?.dispose()
  editor = null
})
</script>

<template>
  <div ref="host" class="h-full min-h-[240px] w-full" />
</template>
