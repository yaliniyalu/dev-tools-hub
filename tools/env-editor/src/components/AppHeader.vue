<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'

defineProps<{
  workspaceName: string
  workspacePath: string
  search: string
  dark: boolean
  unlockedCount: number
}>()

const emit = defineEmits<{
  'update:search': [string]
  toggleTheme: []
  lockAll: []
  closeSession: []
  toggleSidebar: []
}>()
</script>

<template>
  <header class="flex flex-wrap items-center gap-2 border-b px-3 py-2" style="border-color: var(--line); background: var(--panel); padding-top: max(0.5rem, env(safe-area-inset-top))">
    <button class="tap-target rounded px-2 hover-lift md:hidden" type="button" aria-label="Show files" @click="emit('toggleSidebar')">
      <i class="pi pi-bars" />
    </button>
    <div class="min-w-0">
      <div class="text-sm font-semibold leading-tight">Environment Manager</div>
      <div class="muted truncate text-xs" :title="workspacePath">{{ workspaceName }}</div>
    </div>
    <label class="relative order-last min-w-0 w-full flex-1 sm:order-none sm:w-auto" style="max-width: 28rem">
      <span class="sr-only">Search files and variables</span>
      <i class="pi pi-search muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm" />
      <InputText
        :model-value="search"
        class="w-full"
        placeholder="Search files or variables"
        autocomplete="off"
        style="padding-left: 2.1rem"
        @update:model-value="emit('update:search', String($event ?? ''))"
      />
    </label>
    <div class="ml-auto flex items-center gap-1 sm:ml-0">
      <Button class="tap-target" :label="dark ? 'Light' : 'Dark'" text @click="emit('toggleTheme')" />
      <Button class="tap-target" label="Lock all" text :disabled="unlockedCount === 0" @click="emit('lockAll')" />
      <Button class="tap-target" label="Close session" severity="secondary" text @click="emit('closeSession')" />
    </div>
  </header>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}
</style>
