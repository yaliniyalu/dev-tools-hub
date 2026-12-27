<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Toast from 'primevue/toast'
import { useToast } from 'primevue/usetoast'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppHeader from './components/AppHeader.vue'
import FileSidebar from './components/FileSidebar.vue'
import LockedPanel from './components/LockedPanel.vue'
import RawEditor from './components/RawEditor.vue'
import SaveDialog from './components/SaveDialog.vue'
import StructuredEditor from './components/StructuredEditor.vue'
import { navigationBlocked } from './lib/analyze.ts'
import { isSensitiveName } from './lib/sensitive.ts'
import type { ChangeSummary, EnvEntry, EnvFileSummary } from './lib/types.ts'
import { api, ApiError, setSessionToken, type MetaResponse, type UnlockResponse } from './services/api.ts'

interface Session {
  privateKey: string
  content: string
  baseline: string
  baseHash: string
  mode: 'raw' | 'structured'
  maskedNames: string[]
  revealedNames: string[]
  revealValues: boolean
  safe: boolean
  readOnly: boolean
  entries: EnvEntry[]
}

const toast = useToast()
const files = ref<EnvFileSummary[]>([])
const sessions = ref<Record<string, Session>>({})
const selected = ref<string | null>(null)
const search = ref('')
const dark = ref(window.matchMedia('(prefers-color-scheme: dark)').matches)
const workspaceName = ref('Workspace')
const workspacePath = ref('')
const idleMs = ref(10 * 60 * 1000)
const busy = ref(false)
const unlockError = ref('')
const banner = ref('')
const ended = ref(false)
const expired = ref(false)
const sidebarOpen = ref(window.matchMedia('(min-width: 800px)').matches)
const confirmOpen = ref(false)
const confirmTitle = ref('')
const confirmMessage = ref('')
const confirmLabel = ref('Continue')
const saveOpen = ref(false)
const saveSummary = ref<ChangeSummary | null>(null)
const saveReveal = ref(false)
const saveLock = ref(false)
const revision = ref(0)
const rawEditor = ref<{ layout: () => void } | null>(null)
let confirmResolve: ((value: boolean) => void) | null = null
let lastInput = Date.now()
let idleTimer = 0
let heartbeatTimer = 0

const selectedFile = computed(() => files.value.find((file) => file.path === selected.value) ?? null)
const session = computed(() => (selected.value ? sessions.value[selected.value] ?? null : null))
const states = computed(() => {
  const next: Record<string, { unlocked: boolean; dirty: boolean }> = {}
  for (const [filePath, open] of Object.entries(sessions.value)) {
    next[filePath] = { unlocked: true, dirty: open.content !== open.baseline }
  }
  return next
})
const unlockedCount = computed(() => Object.keys(sessions.value).length)
const dirtyCount = computed(() => Object.values(states.value).filter((state) => state.dirty).length)

watch(dark, (value) => {
  document.documentElement.classList.toggle('dark', value)
  const theme = document.querySelector('meta[name="theme-color"]')
  theme?.setAttribute('content', value ? '#14161b' : '#f3f4f6')
}, { immediate: true })

function noteActivity() {
  lastInput = Date.now()
}

function hiddenValue(name: string): boolean {
  const current = session.value
  if (!current) return true
  if (current.maskedNames.includes(name)) return true
  if (current.revealedNames.includes(name) || current.revealValues) return false
  return isSensitiveName(name)
}

async function confirmAction(title: string, message: string, label = 'Continue'): Promise<boolean> {
  confirmTitle.value = title
  confirmMessage.value = message
  confirmLabel.value = label
  confirmOpen.value = true
  return new Promise((resolve) => {
    confirmResolve = resolve
  })
}

function finishConfirm(accepted: boolean) {
  confirmOpen.value = false
  confirmResolve?.(accepted)
  confirmResolve = null
}

async function boot() {
  const token = window.__ENV_EDITOR__?.token
  if (!token) {
    banner.value = 'Open this page with pnpm env:edit so the local session can start.'
    return
  }
  setSessionToken(token)
  try {
    const meta = await api<MetaResponse>('/api/meta')
    workspaceName.value = meta.workspaceName
    workspacePath.value = meta.workspacePath
    idleMs.value = meta.idleMs
    await refreshFiles()
    if (meta.initialFile && files.value.some((file) => file.path === meta.initialFile)) {
      selected.value = meta.initialFile
    } else {
      selected.value = files.value.find((file) => file.prominent)?.path ?? files.value[0]?.path ?? null
    }
  } catch (error) {
    fail(error)
  }
}

async function refreshFiles() {
  const response = await api<{ files: EnvFileSummary[] }>('/api/files')
  files.value = response.files
}

function fail(error: unknown) {
  if (error instanceof ApiError && (error.code === 'SESSION_EXPIRED' || error.status === 401)) {
    lockAll()
    expired.value = true
    return
  }
  const message = error instanceof Error ? error.message : 'The request failed.'
  banner.value = message
  toast.add({ severity: 'error', summary: 'Editor', detail: message, life: 5000 })
}

function selectFile(filePath: string) {
  selected.value = filePath
  unlockError.value = ''
  banner.value = ''
  if (window.matchMedia('(max-width: 799px)').matches) sidebarOpen.value = false
}

async function unlock(privateKey: string) {
  if (!selected.value) return
  busy.value = true
  unlockError.value = ''
  try {
    const response = await api<UnlockResponse>('/api/files/unlock', { path: selected.value, privateKey })
    sessions.value = {
      ...sessions.value,
      [selected.value]: {
        privateKey: response.readOnly ? '' : privateKey,
        content: response.content,
        baseline: response.content,
        baseHash: response.baseHash,
        mode: 'raw',
        maskedNames: [],
        revealedNames: [],
        revealValues: false,
        safe: response.safe,
        readOnly: response.readOnly,
        entries: response.entries,
      },
    }
  } catch (error) {
    unlockError.value = error instanceof Error ? error.message : 'The file could not be unlocked.'
  } finally {
    busy.value = false
  }
}

async function lockCurrent() {
  const filePath = selected.value
  const current = session.value
  if (!filePath || !current) return
  if (navigationBlocked(current.content !== current.baseline, false)) {
    const accepted = await confirmAction('Lock file', 'Unsaved changes in this file will be discarded from the editor.', 'Lock file')
    if (!accepted) return
  }
  lockPath(filePath)
}

function lockPath(filePath: string) {
  const next = { ...sessions.value }
  const open = next[filePath]
  if (open) {
    open.privateKey = ''
    open.content = ''
    open.baseline = ''
    open.entries = []
  }
  delete next[filePath]
  sessions.value = next
}

function lockAll() {
  for (const filePath of Object.keys(sessions.value)) lockPath(filePath)
}

async function requestLockAll() {
  if (dirtyCount.value > 0) {
    const accepted = await confirmAction('Lock all files', 'Unsaved changes will be discarded from this browser session.', 'Lock all')
    if (navigationBlocked(true, accepted)) return
  }
  lockAll()
}

async function closeSession() {
  if (dirtyCount.value > 0) {
    const accepted = await confirmAction('Close session', 'Unsaved changes will be discarded and the local editor will stop.', 'Close session')
    if (navigationBlocked(true, accepted)) return
  }
  lockAll()
  try {
    await api('/api/session/close', {})
  } catch {
    // The server may exit before the response is read.
  }
  ended.value = true
}

function updateContent(value: string) {
  const current = session.value
  const filePath = selected.value
  if (!current || !filePath) return
  current.content = value
}

async function switchMode(mode: 'raw' | 'structured') {
  const current = session.value
  if (!current || current.mode === mode) return
  if (mode === 'structured') {
    try {
      const listed = await api<{ entries: EnvEntry[]; safe: boolean }>('/api/document/entries', { content: current.content })
      current.entries = listed.entries
      current.safe = listed.safe
      if (!listed.safe) {
        await confirmAction('Stay in the raw editor', 'Structured editing cannot represent this file safely. Duplicate keys or unsupported syntax would be lost.', 'Stay in raw')
        return
      }
    } catch (error) {
      fail(error)
      return
    }
  }
  current.mode = mode
  if (mode === 'raw') requestAnimationFrame(() => rawEditor.value?.layout())
}

async function applyEdit(operation: { type: 'add' | 'set' | 'remove' | 'rename'; name: string; value?: string; nextName?: string }) {
  const current = session.value
  if (!current || current.readOnly) return
  try {
    const response = await api<{ content: string; entries: EnvEntry[]; safe: boolean }>('/api/document/apply', {
      content: current.content,
      operation,
    })
    current.content = response.content
    current.entries = response.entries
    current.safe = response.safe
    revision.value += 1
  } catch (error) {
    revision.value += 1
    fail(error)
  }
}

function toggleMask(name: string) {
  const current = session.value
  if (!current) return
  if (current.maskedNames.includes(name)) {
    current.maskedNames = current.maskedNames.filter((item) => item !== name)
    return
  }
  if (current.revealedNames.includes(name)) {
    current.revealedNames = current.revealedNames.filter((item) => item !== name)
    current.maskedNames = [...current.maskedNames, name]
    return
  }
  if (isSensitiveName(name) && !current.revealValues) {
    current.revealedNames = [...current.revealedNames, name]
    return
  }
  current.maskedNames = [...current.maskedNames, name]
}

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ severity: 'success', summary: label, life: 1600 })
  } catch {
    toast.add({ severity: 'error', summary: 'Copy failed', life: 2500 })
  }
}

async function openSave(lockAfter = false) {
  const current = session.value
  const filePath = selected.value
  if (!current || !filePath || saveOpen.value) return
  if (current.readOnly) {
    banner.value = 'This file has no dotenvx public key, so it cannot be encrypted from here.'
    return
  }
  saveLock.value = lockAfter
  saveReveal.value = false
  saveOpen.value = true
  saveSummary.value = null
  try {
    saveSummary.value = await api<ChangeSummary>('/api/files/preview', {
      path: filePath,
      privateKey: current.privateKey,
      content: current.content,
      reveal: false,
      maskedNames: current.maskedNames,
    })
  } catch (error) {
    saveOpen.value = false
    fail(error)
  }
}

async function toggleSaveReveal() {
  const current = session.value
  const filePath = selected.value
  if (!current || !filePath) return
  saveReveal.value = !saveReveal.value
  try {
    saveSummary.value = await api<ChangeSummary>('/api/files/preview', {
      path: filePath,
      privateKey: current.privateKey,
      content: current.content,
      reveal: saveReveal.value,
      maskedNames: current.maskedNames,
    })
  } catch (error) {
    fail(error)
  }
}

async function commitSave(lockAfter: boolean) {
  const current = session.value
  const filePath = selected.value
  if (!current || !filePath || !saveSummary.value || saveSummary.value.blocked) return
  busy.value = true
  try {
    const saved = await api<{ unchanged: boolean; baseHash: string }>('/api/files/save', {
      path: filePath,
      privateKey: current.privateKey,
      content: current.content,
      baseHash: current.baseHash,
    })
    if (saved.unchanged) {
      toast.add({ severity: 'info', summary: 'No changes to encrypt', life: 2200 })
    } else {
      current.baseline = current.content
      current.baseHash = saved.baseHash
      toast.add({ severity: 'success', summary: 'Encrypted and saved', life: 2200 })
    }
    saveOpen.value = false
    saveSummary.value = null
    await refreshFiles()
    if (lockAfter) lockPath(filePath)
  } catch (error) {
    fail(error)
  } finally {
    busy.value = false
  }
}

async function discard() {
  const current = session.value
  if (!current || current.content === current.baseline) return
  const accepted = await confirmAction('Discard changes', 'The editor will return to the last unlocked contents. The file on disk is not changed.', 'Discard')
  if (!accepted) return
  current.content = current.baseline
  const listed = await api<{ entries: EnvEntry[]; safe: boolean }>('/api/document/entries', { content: current.content })
  current.entries = listed.entries
  current.safe = listed.safe
  revision.value += 1
}

async function reloadFile() {
  const current = session.value
  const file = selectedFile.value
  if (!current || !file) return
  await refreshFiles()
  const latest = files.value.find((item) => item.path === file.path)
  const external = latest?.hash && latest.hash !== current.baseHash
  if (current.content !== current.baseline || external) {
    const message = external
      ? 'The file on disk has changed. Reloading replaces the editor contents with that file.'
      : 'Reloading discards unsaved editor changes.'
    const accepted = await confirmAction('Reload file', message, 'Reload')
    if (!accepted) return
  }
  await unlock(current.privateKey)
}

function onSaveShortcut() {
  void openSave(false)
}

function checkIdle() {
  if (ended.value || expired.value || unlockedCount.value === 0) return
  if (Date.now() - lastInput >= idleMs.value) {
    lockAll()
    expired.value = true
  }
}

onMounted(() => {
  void boot()
  window.addEventListener('pointerdown', noteActivity)
  window.addEventListener('keydown', noteActivity)
  window.addEventListener('env-editor-save', onSaveShortcut)
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      onSaveShortcut()
    }
  })
  window.addEventListener('beforeunload', (event) => {
    if (dirtyCount.value > 0 && !ended.value) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  idleTimer = window.setInterval(checkIdle, 5000)
  heartbeatTimer = window.setInterval(() => {
    if (ended.value || expired.value) return
    if (Date.now() - lastInput < 60_000) void api('/api/session/heartbeat', {}).catch((error) => fail(error))
  }, 30_000)
})

onBeforeUnmount(() => {
  window.clearInterval(idleTimer)
  window.clearInterval(heartbeatTimer)
  lockAll()
})
</script>

<template>
  <div class="shell">
    <Toast />
    <AppHeader
      v-model:search="search"
      :workspace-name="workspaceName"
      :workspace-path="workspacePath"
      :dark="dark"
      :unlocked-count="unlockedCount"
      @toggle-theme="dark = !dark"
      @lock-all="requestLockAll"
      @close-session="closeSession"
      @toggle-sidebar="sidebarOpen = !sidebarOpen"
    />
    <div v-if="ended || expired" class="m-auto max-w-md p-6 text-center">
      <h2 class="text-lg font-semibold">{{ ended ? 'Session closed' : 'Session locked' }}</h2>
      <p class="muted mt-2 text-sm">
        {{ ended ? 'The local editor has stopped. Start it again with pnpm env:edit.' : 'Decrypted values were cleared after inactivity. Unlock a file again, or close the session.' }}
      </p>
      <Button v-if="expired && !ended" class="tap-target mt-4" label="Continue" @click="expired = false" />
    </div>
    <div v-else class="flex min-h-0 flex-1">
      <div
        v-if="sidebarOpen"
        class="fixed inset-0 z-20 bg-black/40 md:hidden"
        @click="sidebarOpen = false"
      />
      <aside
        class="z-30 w-[min(100%,18rem)] shrink-0 border-r md:static"
        :class="sidebarOpen ? 'fixed inset-y-0 left-0' : 'hidden md:block'"
        style="border-color: var(--line); background: var(--panel); padding-bottom: env(safe-area-inset-bottom)"
      >
        <FileSidebar :files="files" :selected="selected" :search="search" :states="states" @select="selectFile" />
      </aside>
      <main class="flex min-w-0 flex-1 flex-col" style="padding-bottom: env(safe-area-inset-bottom)">
        <p v-if="banner" class="px-4 py-2 text-sm" style="color: var(--danger)" role="status">{{ banner }}</p>
        <section v-if="!selectedFile" class="m-auto max-w-md p-6 text-center">
          <h2 class="text-lg font-semibold">No environment file selected</h2>
          <p class="muted mt-2 text-sm">Choose a dotenv file from the sidebar. Production files are listed first.</p>
        </section>
        <LockedPanel
          v-else-if="!session && selectedFile.encryption !== 'plain'"
          :file="selectedFile"
          :busy="busy"
          :error="unlockError"
          @unlock="unlock"
        />
        <LockedPanel
          v-else-if="!session && selectedFile.publicKeyName"
          :file="selectedFile"
          :busy="busy"
          :error="unlockError"
          @unlock="unlock"
        />
        <section v-else-if="!session" class="m-auto max-w-lg p-6">
          <h2 class="text-lg font-semibold">{{ selectedFile.name }}</h2>
          <p class="muted mt-2 text-sm">{{ selectedFile.error || 'This file is not encrypted with a dotenvx public key, so this editor will not create one.' }}</p>
          <Button class="tap-target mt-4" label="View plaintext" @click="unlock('')" />
        </section>
        <template v-else-if="session && selectedFile">
          <div class="flex flex-wrap items-center gap-2 border-b px-3 py-2" style="border-color: var(--line)">
            <div class="min-w-0">
              <div class="truncate text-sm font-medium">{{ selectedFile.path }}</div>
              <div class="muted text-xs">
                {{ session.content === session.baseline ? 'Saved' : 'Unsaved changes' }}
                · {{ session.readOnly ? 'Read only' : selectedFile.encryption }}
              </div>
            </div>
            <div class="ml-auto flex flex-wrap gap-1">
              <Button class="tap-target" size="small" :outlined="session.mode !== 'raw'" label="Raw" @click="switchMode('raw')" />
              <Button class="tap-target" size="small" :outlined="session.mode !== 'structured'" label="Structured" @click="switchMode('structured')" />
              <Button class="tap-target" size="small" text label="Discard" @click="discard" />
              <Button class="tap-target" size="small" text label="Reload" @click="reloadFile" />
              <Button class="tap-target" size="small" text label="Lock" @click="lockCurrent" />
              <Button class="tap-target" size="small" label="Encrypt & Save" :disabled="session.readOnly" @click="openSave(false)" />
            </div>
          </div>
          <div class="min-h-0 flex-1">
            <RawEditor
              v-show="session.mode === 'raw'"
              ref="rawEditor"
              :model-value="session.content"
              :dark="dark"
              @update:model-value="updateContent"
            />
            <StructuredEditor
              v-show="session.mode === 'structured'"
              :entries="session.entries"
              :search="search"
              :hidden="hiddenValue"
              :read-only="session.readOnly"
              :revision="revision"
              @add="(name, value) => applyEdit({ type: 'add', name, value })"
              @set="(name, value) => applyEdit({ type: 'set', name, value })"
              @rename="(name, nextName) => applyEdit({ type: 'rename', name, nextName })"
              @remove="(name) => applyEdit({ type: 'remove', name })"
              @copy="copyText"
              @toggle-mask="toggleMask"
            />
          </div>
        </template>
      </main>
    </div>
    <SaveDialog
      :open="saveOpen"
      :summary="saveSummary"
      :busy="busy"
      :reveal="saveReveal"
      @close="saveOpen = false"
      @save="commitSave"
      @toggle-reveal="toggleSaveReveal"
    />
    <Dialog :visible="confirmOpen" modal :header="confirmTitle" :style="{ width: 'min(480px, 96vw)' }" @update:visible="(visible) => { if (!visible) finishConfirm(false) }">
      <p class="text-sm">{{ confirmMessage }}</p>
      <template #footer>
        <Button class="tap-target" label="Cancel" text @click="finishConfirm(false)" />
        <Button class="tap-target" :label="confirmLabel" @click="finishConfirm(true)" />
      </template>
    </Dialog>
  </div>
</template>
