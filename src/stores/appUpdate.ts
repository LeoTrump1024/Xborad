import { version as appVersion } from '../../package.json'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-shell'
import { api, type AppInfo, type CloudRelease } from '@/api'

export type UpdateProgress = {
  stage: 'download' | 'install' | 'done' | 'error' | string
  percent: number
  received: number
  total: number
  message: string
}

const SKIP_KEY = 'xb-skipped-version'

function parseVersion(value: string) {
  return value
    .trim()
    .replace(/^v/i, '')
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((part) => Number(part) || 0)
}

export function isNewer(remote: string, local: string) {
  const a = parseVersion(remote)
  const b = parseVersion(local)
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i += 1) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

function platformOf(info: AppInfo) {
  if (info.os === 'macos') return 'mac'
  if (info.os === 'windows') return 'windows'
  if (info.os === 'linux') return 'linux'
  return 'windows'
}

function channelOf(info: AppInfo) {
  if (info.os === 'macos') return info.arch === 'x86_64' ? 'intel' : 'apple'
  if (info.os === 'windows') return 'installer'
  return 'deb'
}

function skipped(version: string) {
  return localStorage.getItem(SKIP_KEY) === version
}

export const useAppUpdateStore = defineStore('appUpdate', () => {
  const current = ref(appVersion)
  const latest = ref<CloudRelease | null>(null)
  const show = ref(false)
  const checking = ref(false)
  const busy = ref(false)
  const progress = ref<UpdateProgress | null>(null)
  const error = ref('')

  const notes = computed(() => {
    const raw = latest.value?.notes?.trim() || ''
    if (!raw) return []
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
      .filter(Boolean)
  })

  let unlisten: UnlistenFn | null = null

  async function ensureListen() {
    if (unlisten) return
    unlisten = await listen<UpdateProgress>('app-update-progress', (event) => {
      progress.value = event.payload
      if (event.payload.stage === 'error') {
        error.value = event.payload.message
        busy.value = false
      }
      if (event.payload.stage === 'cancelled') {
        error.value = ''
        busy.value = false
        progress.value = null
      }
    })
  }

  async function check(opts?: { silent?: boolean; ignoreSkip?: boolean }) {
    checking.value = true
    error.value = ''
    try {
      const info = await api.getAppInfo()
      current.value = info.version || appVersion
      const remote = await api.cloudLatestRelease(platformOf(info), channelOf(info))
      latest.value = remote
      if (!remote?.version || !isNewer(remote.version, current.value)) {
        if (!opts?.silent) show.value = false
        return { found: false as const, latest: remote }
      }
      if (!opts?.ignoreSkip && !remote.force_update && skipped(remote.version)) {
        return { found: true as const, skipped: true, latest: remote }
      }
      show.value = true
      return { found: true as const, skipped: false, latest: remote }
    } catch (e) {
      error.value = String(e)
      if (!opts?.silent) throw e
      return { found: false as const, latest: null }
    } finally {
      checking.value = false
    }
  }

  function later() {
    if (latest.value?.force_update) return
    if (latest.value) localStorage.setItem(SKIP_KEY, latest.value.version)
    show.value = false
  }

  async function cancel() {
    try {
      await invoke('cancel_app_update')
    } catch {
      /* ignore */
    }
    busy.value = false
    error.value = ''
    progress.value = null
    if (!latest.value?.force_update) {
      show.value = false
    }
  }

  async function openDownloadPage() {
    const url = latest.value?.download_url || 'https://xboard.com.cn'
    try {
      await open(url)
    } catch {
      window.open(url, '_blank', 'noopener')
    }
  }

  async function startUpdate() {
    const item = latest.value
    if (!item || busy.value) return
    busy.value = true
    error.value = ''
    progress.value = {
      stage: 'download',
      percent: 0,
      received: 0,
      total: 0,
      message: '准备下载…',
    }
    await ensureListen()
    const urls = import.meta.env.DEV
      ? [item.local_download_url, item.download_url]
      : [item.download_url]
    try {
      await invoke('download_app_update', {
        req: {
          urls: urls.filter(Boolean),
          filename: item.filename || `Xboard-${item.version}.exe`,
          launch: true,
          sha256: item.sha256,
          version: item.version,
          signature: item.signature,
        },
      })
    } catch (e) {
      const text = String(e)
      busy.value = false
      if (text.includes('已取消')) {
        error.value = ''
        progress.value = null
        return
      }
      error.value = text
    }
  }

  return { current, latest, show, checking, busy, progress, error, notes, check, later, cancel, startUpdate, openDownloadPage }
})
