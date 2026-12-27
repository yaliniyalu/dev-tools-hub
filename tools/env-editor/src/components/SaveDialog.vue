<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import type { ChangeSummary } from '../lib/types.ts'

defineProps<{
  open: boolean
  summary: ChangeSummary | null
  busy: boolean
  reveal: boolean
}>()

const emit = defineEmits<{
  close: []
  save: [lock: boolean]
  toggleReveal: []
}>()
</script>

<template>
  <Dialog
    :visible="open"
    modal
    header="Review encrypted save"
    :style="{ width: 'min(760px, 96vw)' }"
    @update:visible="(visible) => { if (!visible) emit('close') }"
  >
    <div v-if="summary" class="flex flex-col gap-3 text-sm">
      <p>Variables added: {{ summary.added }}</p>
      <p>Variables updated: {{ summary.updated }}</p>
      <p>Variables removed: {{ summary.removed }}</p>
      <p v-if="summary.formattingChanged">Comments or formatting changed.</p>
      <p v-if="summary.unchanged">Nothing has changed.</p>
      <p v-if="summary.blocked" style="color: var(--danger)">{{ summary.blocked }}</p>
      <div class="flex items-center justify-between gap-2">
        <span class="muted">Sensitive values stay hidden until you reveal them.</span>
        <Button class="tap-target" text :label="reveal ? 'Hide values' : 'Reveal values'" @click="emit('toggleReveal')" />
      </div>
      <pre class="max-h-80 overflow-auto rounded p-3 text-xs" style="background: var(--bg)"><template v-for="(line, index) in summary.diff" :key="index"><span :style="{ color: line.kind === 'add' ? 'var(--ok)' : line.kind === 'del' ? 'var(--danger)' : 'var(--warn)' }">{{ line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '~ ' }}{{ line.text }}
</span></template></pre>
    </div>
    <p v-else class="muted text-sm">Preparing the change summary.</p>
    <template #footer>
      <Button class="tap-target" label="Cancel" text @click="emit('close')" />
      <Button class="tap-target" label="Encrypt & Save and Lock" severity="secondary" :disabled="busy || !!summary?.blocked || !!summary?.unchanged" :loading="busy" @click="emit('save', true)" />
      <Button class="tap-target" label="Encrypt & Save" :disabled="busy || !!summary?.blocked || !!summary?.unchanged" :loading="busy" @click="emit('save', false)" />
    </template>
  </Dialog>
</template>
