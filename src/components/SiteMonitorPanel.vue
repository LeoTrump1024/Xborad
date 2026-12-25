<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import OpsEmpty from './ftp/OpsEmpty.vue'
import { NButton, NCheckbox, NInput, NInputNumber, NModal, NSelect, useMessage } from 'naive-ui'
import {
  listenUptimeBeat,
  listenUptimeChecking,
  uptimeBeats,
  uptimeChannels,
  uptimeCheck,
  uptimeDelete,
  uptimeDeleteChannel,
  uptimeList,
  uptimeSave,
  uptimeSaveChannel,
  uptimeTestChannel,
  type NotifyChannel,
  type UptimeBeat,
  type UptimeMonitor,
} from '@/api'

const BEAT_SLOTS = 80

const message = useMessage()
const monitors = ref<UptimeMonitor[]>([])
const channels = ref<NotifyChannel[]>([])
const loading = ref(false)
const checkingIds = ref<Record<string, boolean>>({})
const freshBeatAt = ref<Record<string, number>>({})
const nowMs = ref(Date.now())
const selectedId = ref('')
const beatsById = ref<Record<string, UptimeBeat[]>>({})
const showMonitor = ref(false)
const showChannels = ref(false)
const showChannelForm = ref(false)
const editingId = ref('')
const channelEditingId = ref('')

const form = ref(emptyMonitor())
const channelForm = ref(emptyChannel())

const channelOptions = computed(() => channels.value.map((item) => ({ label: `${item.name} · ${item.kind === 'feishu' ? '飞书' : 'Webhook'}`, value: item.id })))
const activeMonitorCount = computed(() => monitors.value.filter((m) => m.enabled).length)

let unlistenBeat: (() => void) | null = null
let unlistenChecking: (() => void) | null = null
let tickTimer: number | null = null
const freshTimers = new Map<string, number>()

function emptyMonitor() {
  return {
    name: '',
    url: 'https://',
    intervalSec: 60,
    timeoutSec: 10,
    keyword: '',
    retries: 2,
    enabled: true,
    channels: [] as string[],
  }
}

function emptyChannel() {
  return { name: '', kind: 'feishu', url: 'https://', enabled: true }
}

function statusText(status: string) {
  if (status === 'up') return '正常'
  if (status === 'down') return '异常'
  return '等待'
}

function fmt(ts?: number | null) {
  if (!ts) return '-'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function intervalText(sec: number) {
  if (sec % 3600 === 0) return `${sec / 3600} 小时`
  if (sec % 60 === 0) return `${sec / 60} 分钟`
  return `${sec} 秒`
}

function setChecking(id: string, active: boolean) {
  if (active) {
    checkingIds.value = { ...checkingIds.value, [id]: true }
  } else if (checkingIds.value[id]) {
    const next = { ...checkingIds.value }
    delete next[id]
    checkingIds.value = next
  }
}

function markFreshBeat(id: string, at: number) {
  freshBeatAt.value = { ...freshBeatAt.value, [id]: at }
  const prev = freshTimers.get(id)
  if (prev != null) window.clearTimeout(prev)
  const timer = window.setTimeout(() => {
    freshTimers.delete(id)
    if (freshBeatAt.value[id] === at) {
      const next = { ...freshBeatAt.value }
      delete next[id]
      freshBeatAt.value = next
    }
  }, 1600)
  freshTimers.set(id, timer)
}

function getBeats(id: string): UptimeBeat[] {
  const list = beatsById.value[id] || []
  return list.length > BEAT_SLOTS ? list.slice(-BEAT_SLOTS) : list
}

function emptySlotCount(id: string): number {
  return Math.max(0, BEAT_SLOTS - getBeats(id).length)
}

function uptimeRateText(id: string): string {
  const list = getBeats(id)
  if (!list.length) return ''
  const okCount = list.filter((b) => b.ok).length
  const pct = (okCount / list.length) * 100
  return `${pct === 100 ? '100' : pct.toFixed(1)}%`
}

function nextCheckRemainSec(item: UptimeMonitor): number | null {
  if (!item.enabled) return null
  if (!item.checkedAt) return 0
  const intervalMs = Math.max(5, item.intervalSec) * 1000
  const remainMs = item.checkedAt + intervalMs - nowMs.value
  return Math.max(0, Math.ceil(remainMs / 1000))
}

function nextCheckProgress(item: UptimeMonitor): number {
  if (!item.enabled || !item.checkedAt) return 0
  const intervalMs = Math.max(5, item.intervalSec) * 1000
  const elapsed = Math.max(0, nowMs.value - item.checkedAt)
  return Math.min(100, Math.round((elapsed / intervalMs) * 100))
}

function isProbing(item: UptimeMonitor): boolean {
  if (checkingIds.value[item.id]) return true
  if (!item.enabled) return false
  const remain = nextCheckRemainSec(item)
  return remain !== null && remain === 0
}

function formatRemain(sec: number): string {
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600)
    const m = Math.floor((sec % 3600) / 60)
    return m > 0 ? `${h}h ${m}m` : `${h}h`
  }
  if (sec >= 60) {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m}m ${String(s).padStart(2, '0')}s`
  }
  return `${sec}s`
}

function liveStatusText(item: UptimeMonitor): string {
  if (!item.enabled) return '已暂停'
  if (isProbing(item)) return '正在探测…'
  const remain = nextCheckRemainSec(item)
  return remain == null ? '等待检查' : `下次检查 ${formatRemain(remain)}`
}

async function load() {
  loading.value = true
  try {
    const [list, ch] = await Promise.all([uptimeList(), uptimeChannels()])
    monitors.value = list
    channels.value = ch
    if (!selectedId.value && list[0]) selectedId.value = list[0].id
    await loadBeats(list.map((item) => item.id))
  } catch (e) {
    message.error(String(e))
  } finally {
    loading.value = false
  }
}

function openAdd() {
  editingId.value = ''
  form.value = emptyMonitor()
  showMonitor.value = true
}

function openEdit(item: UptimeMonitor) {
  editingId.value = item.id
  form.value = {
    name: item.name,
    url: item.url,
    intervalSec: item.intervalSec,
    timeoutSec: item.timeoutSec,
    keyword: item.keyword,
    retries: item.retries,
    enabled: item.enabled,
    channels: [...item.channels],
  }
  showMonitor.value = true
}

async function saveMonitor() {
  try {
    const saved = await uptimeSave({ id: editingId.value || undefined, ...form.value })
    showMonitor.value = false
    selectedId.value = saved.id
    message.success('已保存，开始按间隔检查')
    await load()
    void checkNow(saved.id, false)
  } catch (e) {
    message.error(String(e))
  }
}

async function removeMonitor(item: UptimeMonitor) {
  try {
    await uptimeDelete(item.id)
    if (selectedId.value === item.id) selectedId.value = ''
    const next = { ...beatsById.value }
    delete next[item.id]
    beatsById.value = next
    await load()
  } catch (e) {
    message.error(String(e))
  }
}

async function checkNow(id: string, toast = true) {
  setChecking(id, true)
  try {
    const item = await uptimeCheck(id)
    const idx = monitors.value.findIndex((row) => row.id === id)
    if (idx >= 0) monitors.value[idx] = item
    if (item.checkedAt) markFreshBeat(id, item.checkedAt)
    await loadBeats([id])
    if (toast) message.success(item.status === 'up' ? '可以访问' : item.message || '检查完成')
  } catch (e) {
    if (toast) message.error(String(e))
  } finally {
    setChecking(id, false)
  }
}

async function loadBeats(ids: string[]) {
  if (!ids.length) {
    beatsById.value = {}
    return
  }
  const pairs = await Promise.all(
    ids.map(async (id) => [id, await uptimeBeats(id, BEAT_SLOTS).catch(() => [] as UptimeBeat[])] as const),
  )
  const next = { ...beatsById.value }
  for (const [id, list] of pairs) next[id] = list
  beatsById.value = next
}

function select(item: UptimeMonitor) {
  selectedId.value = item.id
}

function openChannels() {
  showChannels.value = true
}

function openChannelAdd() {
  channelEditingId.value = ''
  channelForm.value = emptyChannel()
  showChannelForm.value = true
}

function openChannelEdit(item: NotifyChannel) {
  channelEditingId.value = item.id
  channelForm.value = { name: item.name, kind: item.kind, url: item.url, enabled: item.enabled }
  showChannelForm.value = true
}

async function saveChannel() {
  try {
    await uptimeSaveChannel({ id: channelEditingId.value || undefined, ...channelForm.value })
    showChannelForm.value = false
    channels.value = await uptimeChannels()
    message.success('通知已保存')
  } catch (e) {
    message.error(String(e))
  }
}

async function removeChannel(item: NotifyChannel) {
  try {
    await uptimeDeleteChannel(item.id)
    channels.value = await uptimeChannels()
  } catch (e) {
    message.error(String(e))
  }
}

async function testChannel(item: NotifyChannel) {
  try {
    await uptimeTestChannel(item.id)
    message.success('测试通知已发出')
  } catch (e) {
    message.error(String(e))
  }
}

let disposed = false

onMounted(async () => {
  tickTimer = window.setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)
  await load()
  if (disposed) return
  const [offChecking, offBeat] = await Promise.all([
    listenUptimeChecking((id) => {
      if (disposed) return
      setChecking(id, true)
    }),
    listenUptimeBeat(async (item) => {
      if (disposed) return
      setChecking(item.id, false)
      nowMs.value = Date.now()
      const idx = monitors.value.findIndex((row) => row.id === item.id)
      if (idx >= 0) monitors.value[idx] = item
      else monitors.value.push(item)

      // 立即乐观推入最新心跳，保证动效零延迟
      if (item.checkedAt) {
        const cur = beatsById.value[item.id] || []
        const exists = cur.some((b) => b.at === item.checkedAt)
        if (!exists) {
          const appended: UptimeBeat = {
            ok: item.status === 'up' && item.failStreak === 0,
            statusCode: item.statusCode ?? null,
            latencyMs: item.latencyMs ?? 0,
            message: item.message,
            at: item.checkedAt,
          }
          beatsById.value = {
            ...beatsById.value,
            [item.id]: [...cur, appended].slice(-BEAT_SLOTS),
          }
        }
        markFreshBeat(item.id, item.checkedAt)
      }

      const fresh = await uptimeBeats(item.id, BEAT_SLOTS).catch(() => null)
      if (!disposed && fresh) {
        beatsById.value = {
          ...beatsById.value,
          [item.id]: fresh,
        }
      }
    }),
  ])
  if (disposed) {
    offChecking()
    offBeat()
    return
  }
  unlistenChecking = offChecking
  unlistenBeat = offBeat
})

onUnmounted(() => {
  disposed = true
  if (tickTimer != null) {
    window.clearInterval(tickTimer)
    tickTimer = null
  }
  for (const timer of freshTimers.values()) window.clearTimeout(timer)
  freshTimers.clear()
  unlistenChecking?.()
  unlistenChecking = null
  unlistenBeat?.()
  unlistenBeat = null
})
</script>

<template>
  <div class="uptime">
    <div class="toolbar">
      <strong>网页监控</strong>
      <span class="st up">正常 {{ monitors.filter(m => m.status === 'up').length }}</span>
      <span class="st down">异常 {{ monitors.filter(m => m.status === 'down').length }}</span>
      <span v-if="activeMonitorCount" class="live-badge">
        <i class="live-dot" />
        实时探测中
      </span>
      <span class="meta">共 {{ monitors.length }} 项</span>
      <NButton size="small" :loading="loading" @click="load">刷新</NButton>
      <NButton size="small" @click="openChannels">通知设置</NButton>
      <NButton size="small" type="primary" @click="openAdd">添加监控</NButton>
    </div>
    <div class="monitor-note">从本机定时检查，连续失败达到阈值或恢复时通过 Webhook 或飞书通知。</div>
    <OpsEmpty v-if="!monitors.length" kind="monitor" :title="loading ? '正在读取监控' : '暂无监控任务'" description="添加网页地址后，可查看可用性、响应时间和最近检查记录" />
    <div v-else class="table">
      <div class="head">
        <span>状态</span>
        <span>名称</span>
        <span>地址</span>
        <span>耗时</span>
        <span>间隔</span>
        <span>最近检查</span>
        <span>操作</span>
      </div>
      <div v-for="item in monitors" :key="item.id" class="monitor" :class="{ on: item.id === selectedId }">
        <button type="button" class="row" @click="select(item)">
          <span class="st" :class="item.status">{{ statusText(item.status) }}</span>
          <span class="name">{{ item.name }}</span>
          <span class="url" :title="item.url">{{ item.url }}</span>
          <span :class="{ 'flash-val': freshBeatAt[item.id] && freshBeatAt[item.id] === item.checkedAt }">
            {{ item.latencyMs == null ? '-' : `${item.latencyMs} ms` }}
          </span>
          <span>{{ intervalText(item.intervalSec) }}</span>
          <span :class="{ 'flash-val': freshBeatAt[item.id] && freshBeatAt[item.id] === item.checkedAt }">
            {{ fmt(item.checkedAt) }}
          </span>
          <span class="ops" @click.stop>
            <button type="button" :disabled="Boolean(checkingIds[item.id])" @click="checkNow(item.id)">
              {{ checkingIds[item.id] ? '探测中' : '检查' }}
            </button>
            <button type="button" @click="openEdit(item)">编辑</button>
            <button type="button" class="danger" @click="removeMonitor(item)">删除</button>
          </span>
        </button>
        <div class="beat-line">
          <div class="beat-meta">
            <span class="muted beat-msg" :title="item.message">{{ item.message || '还没有检查结果' }}</span>
            <div class="beat-right">
              <span v-if="getBeats(item.id).length" class="uptime-rate">
                可用率 <strong>{{ uptimeRateText(item.id) }}</strong> · 最近 {{ getBeats(item.id).length }} 次
              </span>
              <span class="next-tick" :class="{ probing: isProbing(item), paused: !item.enabled }">
                <i class="tick-dot" />
                {{ liveStatusText(item) }}
              </span>
            </div>
          </div>
          <div class="bars" :title="`最近 ${getBeats(item.id).length} / ${BEAT_SLOTS} 次心跳记录（从旧到新，最右侧实时追加）`">
            <i
              v-for="n in emptySlotCount(item.id)"
              :key="`idle-${n}`"
              class="slot slot-idle"
            />
            <i
              v-for="(beat, idx) in getBeats(item.id)"
              :key="beat.at"
              class="slot"
              :class="[
                beat.ok ? 'up' : 'down',
                {
                  latest: idx === getBeats(item.id).length - 1,
                  fresh: freshBeatAt[item.id] === beat.at,
                },
              ]"
              :title="`${fmt(beat.at)} · ${beat.ok ? '正常' : '失败'} · ${beat.latencyMs} ms · ${beat.message}`"
            />
            <span
              class="slot live-slot"
              :class="{ probing: isProbing(item), paused: !item.enabled }"
              :title="liveStatusText(item)"
            >
              <span
                v-if="item.enabled && !isProbing(item)"
                class="live-fill"
                :style="{ height: `${nextCheckProgress(item)}%` }"
              />
            </span>
          </div>
        </div>
      </div>
    </div>

    <NModal v-model:show="showMonitor" preset="card" :title="editingId ? '编辑监控' : '添加监控'" style="width: 560px">
      <div class="form">
        <label>名称</label>
        <NInput v-model:value="form.name" placeholder="官网" />
        <label>地址</label>
        <NInput v-model:value="form.url" placeholder="https://example.com" />
        <div class="grid">
          <div>
            <label>间隔（秒）</label>
            <NInputNumber v-model:value="form.intervalSec" :min="20" :max="86400" style="width: 100%" />
          </div>
          <div>
            <label>超时（秒）</label>
            <NInputNumber v-model:value="form.timeoutSec" :min="3" :max="60" style="width: 100%" />
          </div>
          <div>
            <label>连续失败几次后告警</label>
            <NInputNumber v-model:value="form.retries" :min="1" :max="5" style="width: 100%" />
          </div>
        </div>
        <label>关键字（可选，页面里必须包含）</label>
        <NInput v-model:value="form.keyword" placeholder="留空则只看能否打开，HTTP 2xx/3xx 视为正常" />
        <label>通知</label>
        <NSelect v-model:value="form.channels" multiple :options="channelOptions" placeholder="先在「通知」里添加飞书或 Webhook" />
        <NCheckbox v-model:checked="form.enabled">启用</NCheckbox>
      </div>
      <template #footer>
        <div class="modal-actions">
          <NButton @click="showMonitor = false">取消</NButton>
          <NButton type="primary" @click="saveMonitor">保存</NButton>
        </div>
      </template>
    </NModal>

    <NModal v-model:show="showChannels" preset="card" title="通知" style="width: 640px">
      <div class="toolbar inner">
        <NButton size="small" type="primary" @click="openChannelAdd">添加通知</NButton>
        <span class="meta">飞书填机器人 Webhook。自定义 Webhook 会收到 JSON：monitor、url、status、message、time。</span>
      </div>
      <div v-if="!channels.length" class="empty">还没有通知通道</div>
      <div v-for="item in channels" :key="item.id" class="ch">
        <div>
          <strong>{{ item.name }}</strong>
          <em>{{ item.kind === 'feishu' ? '飞书' : 'Webhook' }}</em>
          <p>{{ item.url }}</p>
        </div>
        <div class="ops">
          <button type="button" @click="testChannel(item)">测试</button>
          <button type="button" @click="openChannelEdit(item)">编辑</button>
          <button type="button" class="danger" @click="removeChannel(item)">删除</button>
        </div>
      </div>
    </NModal>

    <NModal v-model:show="showChannelForm" preset="card" :title="channelEditingId ? '编辑通知' : '添加通知'" style="width: 520px">
      <div class="form">
        <label>名称</label>
        <NInput v-model:value="channelForm.name" placeholder="运维群" />
        <label>类型</label>
        <NSelect
          v-model:value="channelForm.kind"
          :options="[
            { label: '飞书机器人', value: 'feishu' },
            { label: '自定义 Webhook', value: 'webhook' },
          ]"
        />
        <label>地址</label>
        <NInput
          v-model:value="channelForm.url"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 4 }"
          placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
        />
        <NCheckbox v-model:checked="channelForm.enabled">启用</NCheckbox>
      </div>
      <template #footer>
        <div class="modal-actions">
          <NButton @click="showChannelForm = false">取消</NButton>
          <NButton type="primary" @click="saveChannel">保存</NButton>
        </div>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.uptime {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 16px 14px;
  overflow: hidden;
}
.toolbar > .meta { margin-right: auto; }
.monitor-note { font-size: 12px; color: var(--xb-text-secondary); margin-bottom: 12px; }
.st {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  justify-self: start;
  font-size: 12px;
  background: color-mix(in srgb, currentColor 8%, transparent);
  padding: 2px 7px;
  border-radius: 5px;
}
.st::before { content: ''; width: 6px; height: 6px; background: currentColor; border-radius: 50%; }
.toolbar {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.toolbar.inner { margin-bottom: 10px; }
.meta, .muted { color: var(--xb-text-secondary); font-size: 12px; }
.table {
  flex: 1 1 0;
  width: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  min-height: 0;
  border: 1px solid var(--xb-border);
  border-radius: 8px;
}
.head, .monitor { width: 100%; min-width: 0; box-sizing: border-box; }
.head, .row {
  display: grid;
  grid-template-columns: 72px minmax(90px, 0.9fr) minmax(120px, 1.5fr) 82px 72px 138px 136px;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  text-align: left;
  box-sizing: border-box;
}
.head > span, .row > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.head {
  position: sticky;
  top: 0;
  z-index: 2;
  font-weight: 600;
  background: var(--xb-surface-inset, var(--xb-surface));
  border-bottom: 1px solid var(--xb-border);
  color: var(--xb-text-secondary);
  font-size: 12px;
}
.row {
  width: 100%;
  border: none;
  border-top: 1px solid var(--xb-border);
  background: transparent;
  color: var(--xb-text);
  cursor: pointer;
  font-size: 13px;
}
.monitor { border-top: 1px solid var(--xb-border); }
.monitor.on { background: color-mix(in srgb, var(--xb-primary) 8%, transparent); }
.row { border-top: none; }
.beat-line { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 6px; }
.beat-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}
.beat-msg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.beat-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--xb-text-secondary);
}
.uptime-rate strong {
  color: var(--xb-text);
  font-weight: 600;
}
.live-badge,
.next-tick {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.live-badge {
  color: #18a058;
  background: color-mix(in srgb, #18a058 10%, transparent);
  padding: 2px 8px;
  border-radius: 5px;
}
.live-dot,
.tick-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #18a058;
  display: inline-block;
  flex: 0 0 auto;
  animation: xb-pulse-dot 1.8s ease-in-out infinite;
}
.next-tick.probing {
  color: var(--xb-primary);
  font-weight: 500;
}
.next-tick.probing .tick-dot {
  background: var(--xb-primary);
  animation: xb-pulse-dot 0.7s ease-in-out infinite;
}
.next-tick.paused .tick-dot {
  background: var(--xb-text-secondary);
  opacity: 0.45;
  animation: none;
}
.flash-val {
  animation: xb-val-flash 1.4s ease-out;
}
.name { font-weight: 600; }
.url { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--xb-text-secondary); }
.st.up, .detail-top .up { color: #18a058; }
.st.down, .detail-top .down { color: #d03050; }
.st.pending { color: var(--xb-text-secondary); }
.ops { display: flex; gap: 8px; }
.ops button {
  border: none;
  background: transparent;
  color: var(--xb-primary);
  cursor: pointer;
  padding: 0;
}
.ops button:disabled {
  opacity: 0.55;
  cursor: default;
}
.ops button.danger { color: #d03050; }
.empty { padding: 28px 12px; color: var(--xb-text-secondary); }
.bars {
  width: 100%;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(81, minmax(0, 1fr));
  gap: 3px;
  height: 32px;
  padding: 2px 0;
  box-sizing: border-box;
  overflow: hidden;
}
.bars .slot {
  width: 100%;
  height: 100%;
  padding: 0;
  margin: 0;
  border-radius: 3px;
  display: block;
  box-sizing: border-box;
  transition: transform 0.16s ease, filter 0.16s ease, background-color 0.2s ease;
}
.bars .slot.slot-idle {
  background: color-mix(in srgb, var(--xb-text) 8%, transparent);
}
.bars .slot.up {
  background: #18a058;
}
.bars .slot.down {
  background: #d03050;
}
.bars .slot.up:hover,
.bars .slot.down:hover {
  transform: scaleY(1.14);
  filter: brightness(1.12);
}
.bars .slot.latest.up {
  box-shadow: 0 0 0 1px color-mix(in srgb, #18a058 55%, transparent);
}
.bars .slot.latest.down {
  box-shadow: 0 0 0 1px color-mix(in srgb, #d03050 55%, transparent);
}
.bars .slot.up.fresh {
  animation: xb-beat-in 0.55s cubic-bezier(0.22, 1, 0.36, 1), xb-beat-glow-up 1.5s ease-out;
}
.bars .slot.down.fresh {
  animation: xb-beat-in 0.55s cubic-bezier(0.22, 1, 0.36, 1), xb-beat-glow-down 1.5s ease-out;
}
.bars .live-slot {
  position: relative;
  overflow: hidden;
  border: 1px dashed color-mix(in srgb, #18a058 55%, transparent);
  background: color-mix(in srgb, #18a058 10%, transparent);
}
.bars .live-slot .live-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(to top, color-mix(in srgb, #18a058 70%, transparent), color-mix(in srgb, #18a058 25%, transparent));
  transition: height 0.9s linear;
}
.bars .live-slot.probing {
  border-style: solid;
  border-color: var(--xb-primary);
  background: color-mix(in srgb, var(--xb-primary) 26%, transparent);
  animation: xb-probe-scan 0.85s ease-in-out infinite;
}
.bars .live-slot.paused {
  border-color: color-mix(in srgb, var(--xb-text) 18%, transparent);
  background: color-mix(in srgb, var(--xb-text) 4%, transparent);
}

@keyframes xb-pulse-dot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.8); }
}

@keyframes xb-beat-in {
  0% { opacity: 0; transform: translateX(8px) scaleY(0.35); }
  65% { opacity: 1; transform: translateX(0) scaleY(1.1); }
  100% { opacity: 1; transform: translateX(0) scaleY(1); }
}

@keyframes xb-beat-glow-up {
  0% { box-shadow: 0 0 10px 2px color-mix(in srgb, #18a058 75%, transparent); filter: brightness(1.35); }
  100% { box-shadow: none; filter: brightness(1); }
}

@keyframes xb-beat-glow-down {
  0% { box-shadow: 0 0 10px 2px color-mix(in srgb, #d03050 75%, transparent); filter: brightness(1.35); }
  100% { box-shadow: none; filter: brightness(1); }
}

@keyframes xb-probe-scan {
  0%, 100% { opacity: 0.45; transform: scaleY(0.78); }
  50% { opacity: 1; transform: scaleY(1.06); }
}

@keyframes xb-val-flash {
  0% { color: #18a058; }
  100% { color: inherit; }
}
.form { display: flex; flex-direction: column; gap: 8px; }
.form label { font-size: 12px; color: var(--xb-text-secondary); }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.ch {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--xb-border);
}
.ch p { margin: 4px 0 0; color: var(--xb-text-secondary); font-size: 12px; word-break: break-all; }
.ch em { margin-left: 8px; font-style: normal; color: var(--xb-text-secondary); font-size: 12px; }
</style>
