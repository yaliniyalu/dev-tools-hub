<script setup lang="ts">
import { computed } from 'vue'
import { environmentRank, formatFingerprint, groupLabel } from '../lib/labels.ts'
import type { EnvFileSummary } from '../lib/types.ts'

const props = defineProps<{
  files: EnvFileSummary[]
  selected: string | null
  search: string
  states: Record<string, { unlocked: boolean; dirty: boolean }>
}>()

const emit = defineEmits<{ select: [string] }>()

const groups = computed(() => {
  const query = props.search.trim().toLowerCase()
  const visible = props.files.filter((file) => {
    if (!query) return true
    return `${file.path} ${file.environment} ${groupLabel(file.directory)}`.toLowerCase().includes(query)
  })
  const buckets = new Map<string, EnvFileSummary[]>()
  for (const file of visible) {
    const list = buckets.get(file.directory) ?? []
    list.push(file)
    buckets.set(file.directory, list)
  }
  return [...buckets.entries()]
    .map(([directory, items]) => ({
      directory,
      label: groupLabel(directory),
      prominent: items.some((item) => item.prominent),
      items: items.sort((a, b) => environmentRank(a.environment) - environmentRank(b.environment) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => Number(b.prominent) - Number(a.prominent) || a.label.localeCompare(b.label))
})

function tone(file: EnvFileSummary): string {
  const state = props.states[file.path]
  if (!file.exists) return 'var(--muted)'
  if (state?.dirty) return 'var(--warn)'
  if (state?.unlocked) return 'var(--ok)'
  if (file.encryption === 'invalid') return 'var(--danger)'
  if (file.encryption === 'encrypted' || file.encryption === 'partial') return 'var(--warn)'
  return 'var(--muted)'
}

function statusLabel(file: EnvFileSummary): string {
  const state = props.states[file.path]
  if (!file.exists) return 'Missing'
  if (state?.dirty) return 'Unsaved'
  if (state?.unlocked) return 'Unlocked'
  if (file.encryption === 'encrypted') return 'Encrypted'
  if (file.encryption === 'partial') return 'Partial'
  if (file.encryption === 'invalid') return 'Invalid'
  return 'Plain'
}
</script>

<template>
  <nav class="flex h-full min-h-0 flex-col overflow-y-auto p-2" aria-label="Environment files">
    <p v-if="groups.length === 0" class="muted px-2 py-6 text-sm">
      {{ search.trim() ? 'No environment files match this search.' : 'No environment files were found.' }}
    </p>
    <section v-for="group in groups" :key="group.directory" class="mb-3">
      <h2 class="muted px-2 py-1 text-xs font-semibold tracking-wide uppercase">{{ group.label }}</h2>
      <button
        v-for="file in group.items"
        :key="file.path"
        type="button"
        class="tap-target hover-lift mb-1 flex w-full items-start gap-2 rounded px-2 py-2 text-left"
        :aria-current="selected === file.path ? 'page' : undefined"
        :style="selected === file.path ? { background: 'var(--chip)' } : undefined"
        @click="emit('select', file.path)"
      >
        <span class="mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full" :style="{ background: tone(file) }" :aria-hidden="true" />
        <span class="min-w-0">
          <span class="block truncate text-sm font-medium">{{ file.name }}</span>
          <span class="muted block truncate text-xs">
            {{ statusLabel(file) }}
            <template v-if="file.variableCount !== null"> · {{ file.variableCount }} vars</template>
          </span>
          <span v-if="file.fingerprint" class="muted mono block truncate text-[11px]">{{ formatFingerprint(file.fingerprint) }}</span>
        </span>
      </button>
    </section>
  </nav>
</template>
