<script setup lang="ts">
import Button from 'primevue/button'
import { ref } from 'vue'
import { formatFingerprint } from '../lib/labels.ts'
import type { EnvFileSummary } from '../lib/types.ts'

defineProps<{
  file: EnvFileSummary
  busy: boolean
  error: string
}>()

const emit = defineEmits<{ unlock: [string] }>()
const privateKey = ref('')
const visible = ref(false)

function submit() {
  emit('unlock', privateKey.value)
  privateKey.value = ''
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-lg flex-col gap-4 p-4">
    <div>
      <h2 class="text-lg font-semibold">Unlock {{ file.name }}</h2>
      <p class="mono muted mt-1 text-sm break-all">{{ file.path }}</p>
    </div>
    <dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
      <div class="panel rounded p-3">
        <dt class="muted text-xs">Encryption</dt>
        <dd class="mt-1 capitalize">{{ file.encryption }}</dd>
      </div>
      <div class="panel rounded p-3">
        <dt class="muted text-xs">Public key fingerprint</dt>
        <dd class="mono mt-1">{{ formatFingerprint(file.fingerprint) }}</dd>
      </div>
    </dl>
    <form class="panel flex flex-col gap-3 rounded p-4" @submit.prevent="submit">
      <label class="text-sm font-medium" for="private-key">Private key</label>
      <div class="flex gap-2">
        <input
          id="private-key"
          v-model="privateKey"
          class="min-w-0 flex-1 rounded border px-3 py-2"
          style="border-color: var(--line); background: var(--bg); color: var(--ink)"
          :type="visible ? 'text' : 'password'"
          autocomplete="off"
          spellcheck="false"
          data-1p-ignore
          data-lpignore="true"
          :disabled="busy"
        />
        <Button type="button" class="tap-target" :label="visible ? 'Hide' : 'Show'" text @click="visible = !visible" />
      </div>
      <p v-if="error" class="text-sm" style="color: var(--danger)" role="alert">{{ error }}</p>
      <p v-else-if="file.error" class="muted text-sm">{{ file.error }}</p>
      <Button class="tap-target" type="submit" label="Unlock" :loading="busy" :disabled="busy || privateKey.trim().length === 0" />
    </form>
  </section>
</template>
