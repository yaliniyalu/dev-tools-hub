<script setup lang="ts">
import Button from 'primevue/button'
import { computed, reactive, watch } from 'vue'
import { isSensitiveName, isValidEnvName } from '../lib/sensitive.ts'
import type { EnvEntry } from '../lib/types.ts'

const props = defineProps<{
  entries: EnvEntry[]
  search: string
  hidden: (name: string) => boolean
  readOnly: boolean
  revision: number
}>()

const emit = defineEmits<{
  add: [name: string, value: string]
  set: [name: string, value: string]
  rename: [name: string, nextName: string]
  remove: [name: string]
  copy: [value: string, label: string]
  toggleMask: [name: string]
}>()

const draft = reactive({ name: '', value: '' })
const edits = reactive<Record<string, { name: string; value: string }>>({})

const visible = computed(() => {
  const query = props.search.trim().toLowerCase()
  return props.entries.filter((entry) => {
    if (!query) return true
    return entry.name.toLowerCase().includes(query) || entry.value.toLowerCase().includes(query)
  })
})

function resetDrafts() {
  for (const key of Object.keys(edits)) delete edits[key]
  for (const entry of props.entries) edits[entry.name] = { name: entry.name, value: entry.value }
}

watch(() => [props.revision, props.entries] as const, () => resetDrafts(), { immediate: true })

function row(entry: EnvEntry) {
  return edits[entry.name] ?? (edits[entry.name] = { name: entry.name, value: entry.value })
}

function commitValue(entry: EnvEntry) {
  const current = row(entry)
  if (current.name !== entry.name) {
    emit('rename', entry.name, current.name.trim())
    return
  }
  if (current.value !== entry.value) emit('set', entry.name, current.value)
}

function add() {
  emit('add', draft.name.trim(), draft.value)
  draft.name = ''
  draft.value = ''
}

function validation(entry: EnvEntry): string {
  if (entry.duplicate) return 'Duplicate'
  if (!entry.validName) return 'Check name'
  if (entry.plainKey) return 'Kept plaintext'
  return 'Ready'
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <form v-if="!readOnly" class="flex flex-col gap-2 border-b p-3 sm:flex-row" style="border-color: var(--line)" @submit.prevent="add">
      <input v-model="draft.name" class="rounded border px-3 py-2 sm:w-56" style="border-color: var(--line); background: var(--bg)" placeholder="NEW_VARIABLE" autocomplete="off" spellcheck="false" aria-label="New variable name" />
      <input v-model="draft.value" class="min-w-0 flex-1 rounded border px-3 py-2" style="border-color: var(--line); background: var(--bg)" placeholder="Value" autocomplete="off" spellcheck="false" aria-label="New variable value" />
      <Button class="tap-target" type="submit" label="Add variable" :disabled="!isValidEnvName(draft.name.trim())" />
    </form>
    <div class="min-h-0 flex-1 overflow-auto">
      <p v-if="visible.length === 0" class="muted p-6 text-sm">No variables match this search.</p>
      <table v-else class="w-full border-collapse text-sm">
        <thead class="sticky top-0" style="background: var(--panel)">
          <tr class="muted text-left text-xs">
            <th class="px-3 py-2 font-medium">Name</th>
            <th class="px-3 py-2 font-medium">Value</th>
            <th class="px-3 py-2 font-medium">Encryption</th>
            <th class="px-3 py-2 font-medium">Validation</th>
            <th class="px-3 py-2 font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in visible" :key="`${entry.name}-${entry.comment ?? ''}`" class="border-t align-top" style="border-color: var(--line)">
            <td class="px-3 py-2">
              <input
                v-model="row(entry).name"
                class="mono w-full rounded border px-2 py-2"
                style="border-color: var(--line); background: var(--bg)"
                :disabled="readOnly"
                autocomplete="off"
                spellcheck="false"
                :aria-label="`Name for ${entry.name}`"
                @blur="commitValue(entry)"
              />
            </td>
            <td class="px-3 py-2">
              <input
                v-model="row(entry).value"
                class="mono w-full rounded border px-2 py-2"
                style="border-color: var(--line); background: var(--bg)"
                :type="hidden(entry.name) ? 'password' : 'text'"
                :disabled="readOnly"
                autocomplete="off"
                spellcheck="false"
                :aria-label="`Value for ${entry.name}`"
                @blur="commitValue(entry)"
              />
              <p v-if="entry.comment" class="muted mt-1 text-xs"># {{ entry.comment }}</p>
            </td>
            <td class="px-3 py-2">{{ entry.plainKey ? 'Plain key' : 'Encrypts on save' }}</td>
            <td class="px-3 py-2">
              <span :style="{ color: entry.duplicate ? 'var(--danger)' : 'var(--ok)' }">{{ validation(entry) }}</span>
              <span v-if="isSensitiveName(entry.name)" class="muted block text-xs">Sensitive</span>
            </td>
            <td class="px-3 py-2">
              <div class="flex flex-wrap gap-1">
                <Button class="tap-target" size="small" text :label="hidden(entry.name) ? 'Reveal' : 'Mask'" @click="emit('toggleMask', entry.name)" />
                <Button class="tap-target" size="small" text label="Copy name" @click="emit('copy', entry.name, 'Variable name copied')" />
                <Button class="tap-target" size="small" text label="Copy value" @click="emit('copy', entry.value, 'Value copied')" />
                <Button v-if="!readOnly" class="tap-target" size="small" text severity="danger" label="Delete" @click="emit('remove', entry.name)" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
