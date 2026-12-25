<script setup lang="ts">
import ToolTextPanel from '@/components/ToolTextPanel.vue'
import { computed, onUnmounted, ref } from 'vue'
import { CopyOutline, PlayOutline, StopOutline, TrashOutline } from '@vicons/ionicons5'
import { NButton, NCheckbox, NIcon, NInput, NRadioButton, NRadioGroup, NTag, useMessage } from 'naive-ui'

const props = defineProps<{ tool: string }>()
const message = useMessage()

function copyText(text: string) {
  if (!text) return
  void navigator.clipboard.writeText(text).then(() => message.success('已复制'))
}

// ── 1. JSON 解析 ──
const jsonInput = ref('{\n  "name": "Xboard",\n  "version": "2.0.0",\n  "features": ["MySQL", "Redis", "SSH", "Software"]\n}')
const jsonError = ref('')
const jsonOutput = ref('')
function formatJson(spaces = 2) {
  try {
    const parsed = JSON.parse(jsonInput.value)
    jsonOutput.value = JSON.stringify(parsed, null, spaces)
    jsonError.value = ''
  } catch (e) {
    jsonError.value = String(e)
  }
}
function escapeJson() {
  jsonOutput.value = JSON.stringify(jsonInput.value)
  jsonError.value = ''
}
function unescapeJson() {
  try {
    const val = JSON.parse(jsonInput.value)
    jsonOutput.value = typeof val === 'string' ? val : JSON.stringify(val, null, 2)
    jsonError.value = ''
  } catch (e) {
    jsonError.value = String(e)
  }
}

// ── 2. Git 备忘录 ──
const gitQuery = ref('')
const GIT_CHEATS = [
  { group: '基础操作', cmd: 'git init', desc: '初始化本地 Git 仓库' },
  { group: '基础操作', cmd: 'git clone <url>', desc: '克隆远程仓库到本地' },
  { group: '基础操作', cmd: 'git status -sb', desc: '简洁查看工作区与暂存区状态' },
  { group: '基础操作', cmd: 'git add -A', desc: '将所有新增、修改和删除加入暂存区' },
  { group: '基础操作', cmd: 'git commit -m "feat: ..."', desc: '提交暂存区更改' },
  { group: '基础操作', cmd: 'git commit --amend --no-edit', desc: '将暂存区修改追加到上一次提交' },
  { group: '分支管理', cmd: 'git branch -a', desc: '查看所有本地与远程分支' },
  { group: '分支管理', cmd: 'git switch -c <branch>', desc: '创建并切换到新分支' },
  { group: '分支管理', cmd: 'git merge --no-ff <branch>', desc: '保留合并记录地合并目标分支' },
  { group: '分支管理', cmd: 'git rebase main', desc: '将当前分支变基到 main 最新提交' },
  { group: '分支管理', cmd: 'git branch -D <branch>', desc: '强制删除本地分支' },
  { group: '撤销与回滚', cmd: 'git restore <file>', desc: '丢弃工作区文件修改' },
  { group: '撤销与回滚', cmd: 'git reset --soft HEAD~1', desc: '撤销最近一次提交，保留更改在暂存区' },
  { group: '撤销与回滚', cmd: 'git reset --hard HEAD~1', desc: '彻底回退到上一个提交（丢弃未提交修改）' },
  { group: '撤销与回滚', cmd: 'git revert <commit>', desc: '生成反向提交以安全撤销历史提交' },
  { group: '暂存与日志', cmd: 'git stash push -m "wip"', desc: '临时保存当前未提交的修改' },
  { group: '暂存与日志', cmd: 'git stash pop', desc: '恢复最近一次暂存并删除记录' },
  { group: '暂存与日志', cmd: 'git log --oneline --graph -n 20', desc: '图形化查看最近 20 条提交历史' },
  { group: '远程同步', cmd: 'git fetch --prune', desc: '拉取远程更新并清理已删除的远程分支引用' },
  { group: '远程同步', cmd: 'git push -u origin <branch>', desc: '推送分支并建立上游追踪关系' },
  { group: '远程同步', cmd: 'git push --force-with-lease', desc: '安全强推（避免覆盖他人新提交）' },
]
const filteredGit = computed(() => {
  const q = gitQuery.value.trim().toLowerCase()
  if (!q) return GIT_CHEATS
  return GIT_CHEATS.filter(
    (i) => i.cmd.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q) || i.group.toLowerCase().includes(q),
  )
})

// ── 3. 正则备忘录 ──
const regexCheatQuery = ref('')
const REGEX_CHEATS = [
  { group: '常用校验', name: '手机号（中国大陆）', pattern: '^1[3-9]\\d{9}$' },
  { group: '常用校验', name: '电子邮箱', pattern: '^[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}$' },
  { group: '常用校验', name: 'URL 链接', pattern: '^https?:\\/\\/[\\w.-]+(?:\\.[\\w.-]+)+[\\w\\-._~:/?#[\\]@!$&\'()*+,;=.]*$' },
  { group: '常用校验', name: 'IPv4 地址', pattern: '^(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$' },
  { group: '常用校验', name: '中文字符', pattern: '[\\u4e00-\\u9fa5]+' },
  { group: '常用校验', name: '强密码（8位以上含大小写与数字）', pattern: '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}$' },
  { group: '常用校验', name: '日期 YYYY-MM-DD', pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$' },
  { group: '常用校验', name: '十六进制颜色', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
  { group: '语法速查', name: '数字 / 非数字', pattern: '\\d  /  \\D' },
  { group: '语法速查', name: '单词字符 / 空白字符', pattern: '\\w  /  \\s' },
  { group: '语法速查', name: '非贪婪匹配', pattern: '.*?  /  .+?' },
  { group: '语法速查', name: '正向先行断言 / 负向先行断言', pattern: '(?=abc)  /  (?!abc)' },
  { group: '语法速查', name: '命名捕获组', pattern: '(?<name>pattern)' },
]
const filteredRegexCheats = computed(() => {
  const q = regexCheatQuery.value.trim().toLowerCase()
  if (!q) return REGEX_CHEATS
  return REGEX_CHEATS.filter(
    (i) => i.name.toLowerCase().includes(q) || i.pattern.toLowerCase().includes(q) || i.group.toLowerCase().includes(q),
  )
})

// ── 4. 正则测试 ──
const regexPattern = ref('([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})')
const regexFlags = ref('g')
const regexText = ref('联系我们：admin@example.com 或 support@example.org 获取帮助。')
const regexReplace = ref('[$1 at $2]')
const regexResult = computed(() => {
  if (!regexPattern.value) return { error: '', matches: [] as Array<{ full: string; index: number; groups: string[] }>, replaced: regexText.value }
  try {
    const flags = regexFlags.value.includes('g') ? regexFlags.value : `${regexFlags.value}g`
    const re = new RegExp(regexPattern.value, flags)
    const matches: Array<{ full: string; index: number; groups: string[] }> = []
    let m: RegExpExecArray | null
    while ((m = re.exec(regexText.value)) !== null) {
      matches.push({ full: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? '') })
      if (m[0] === '') re.lastIndex++
      if (matches.length >= 200) break
    }
    const replaced = regexText.value.replace(new RegExp(regexPattern.value, regexFlags.value), regexReplace.value)
    return { error: '', matches, replaced }
  } catch (e) {
    return { error: String(e), matches: [], replaced: '' }
  }
})

// ── 5. URL 请求计时分析 ──
const timingUrl = ref('https://example.com')
const timingLoading = ref(false)
const timingResult = ref<{ status: number; totalMs: number; size: number; headers: Array<[string, string]>; error?: string } | null>(null)
async function runTiming() {
  const url = timingUrl.value.trim()
  if (!url) return
  timingLoading.value = true
  timingResult.value = null
  const start = performance.now()
  try {
    const resp = await fetch(url, { method: 'GET' })
    const text = await resp.text()
    const totalMs = Math.round(performance.now() - start)
    const headers: Array<[string, string]> = []
    resp.headers.forEach((v, k) => headers.push([k, v]))
    timingResult.value = { status: resp.status, totalMs, size: new Blob([text]).size, headers }
  } catch (e) {
    timingResult.value = { status: 0, totalMs: Math.round(performance.now() - start), size: 0, headers: [], error: String(e) }
  } finally {
    timingLoading.value = false
  }
}

// ── 6. Chmod 计算器 ──
const chmod = ref({
  ur: true, uw: true, ux: true,
  gr: true, gw: false, gx: true,
  or: true, ow: false, ox: true,
})
const chmodOctal = computed(() => {
  const c = chmod.value
  const u = (c.ur ? 4 : 0) + (c.uw ? 2 : 0) + (c.ux ? 1 : 0)
  const g = (c.gr ? 4 : 0) + (c.gw ? 2 : 0) + (c.gx ? 1 : 0)
  const o = (c.or ? 4 : 0) + (c.ow ? 2 : 0) + (c.ox ? 1 : 0)
  return `${u}${g}${o}`
})
const chmodSym = computed(() => {
  const c = chmod.value
  return [
    c.ur ? 'r' : '-', c.uw ? 'w' : '-', c.ux ? 'x' : '-',
    c.gr ? 'r' : '-', c.gw ? 'w' : '-', c.gx ? 'x' : '-',
    c.or ? 'r' : '-', c.ow ? 'w' : '-', c.ox ? 'x' : '-',
  ].join('')
})
function setChmodPreset(octal: string) {
  const [u, g, o] = octal.split('').map((d) => Number(d) || 0)
  chmod.value = {
    ur: !!(u & 4), uw: !!(u & 2), ux: !!(u & 1),
    gr: !!(g & 4), gw: !!(g & 2), gx: !!(g & 1),
    or: !!(o & 4), ow: !!(o & 2), ox: !!(o & 1),
  }
}

// ── 7. Cron 表达式解析器 ──
const cronExpr = ref('*/15 * * * *')
const CRON_PRESETS = [
  { label: '每分钟', expr: '* * * * *' },
  { label: '每 15 分钟', expr: '*/15 * * * *' },
  { label: '每小时整点', expr: '0 * * * *' },
  { label: '每天凌晨 2 点', expr: '0 2 * * *' },
  { label: '每周一 9 点', expr: '0 9 * * 1' },
  { label: '每月 1 号 0 点', expr: '0 0 1 * *' },
]
function matchCronField(field: string, value: number, min: number, max: number): boolean {
  for (const part of field.split(',')) {
    const p = part.trim()
    if (p === '*') return true
    if (p.startsWith('*/')) {
      const step = Number(p.slice(2))
      if (step > 0 && (value - min) % step === 0) return true
    } else if (p.includes('-')) {
      const [a, b] = p.split('-').map(Number)
      if (!Number.isNaN(a) && !Number.isNaN(b) && value >= a && value <= b) return true
    } else {
      const n = Number(p)
      if (!Number.isNaN(n) && n >= min && n <= max && n === value) return true
    }
  }
  return false
}
const cronParsed = computed(() => {
  const parts = cronExpr.value.trim().split(/\s+/)
  if (parts.length !== 5) return { error: '请输入标准 5 段 Cron 表达式（分 时 日 月 周）', nextRuns: [] as string[], summary: '' }
  const [minF, hourF, domF, monF, dowF] = parts
  const nextRuns: string[] = []
  const d = new Date()
  d.setSeconds(0, 0)
  d.setMinutes(d.getMinutes() + 1)
  const limit = 60 * 24 * 60 // 最多向前搜索 60 天
  for (let i = 0; i < limit && nextRuns.length < 10; i++) {
    if (!matchCronField(monF, d.getMonth() + 1, 1, 12)) {
      d.setMonth(d.getMonth() + 1, 1)
      d.setHours(0, 0, 0, 0)
      i += 24 * 60
      continue
    }
    if (!matchCronField(domF, d.getDate(), 1, 31) || !matchCronField(dowF, d.getDay(), 0, 6)) {
      d.setDate(d.getDate() + 1)
      d.setHours(0, 0, 0, 0)
      i += 24 * 60
      continue
    }
    if (!matchCronField(hourF, d.getHours(), 0, 23)) {
      d.setHours(d.getHours() + 1, 0, 0, 0)
      i += 60
      continue
    }
    if (matchCronField(minF, d.getMinutes(), 0, 59)) {
      nextRuns.push(d.toLocaleString('zh-CN', { hour12: false }))
    }
    d.setMinutes(d.getMinutes() + 1)
  }
  return {
    error: '',
    summary: `分(${minF}) · 时(${hourF}) · 日(${domF}) · 月(${monF}) · 周(${dowF})`,
    nextRuns,
  }
})

// ── 8. Diff 差异对比 ──
const diffLeft = ref('server {\n  listen 80;\n  server_name example.com;\n  root /var/www/old;\n}')
const diffRight = ref('server {\n  listen 443 ssl;\n  server_name example.com;\n  root /var/www/new;\n  gzip on;\n}')
const diffLines = computed(() => {
  const a = diffLeft.value.split('\n')
  const b = diffRight.value.split('\n')
  const max = Math.max(a.length, b.length)
  const rows: Array<{ ln: number; left: string; right: string; kind: 'same' | 'mod' | 'add' | 'del' }> = []
  for (let i = 0; i < max; i++) {
    const l = a[i]
    const r = b[i]
    if (l === r) rows.push({ ln: i + 1, left: l ?? '', right: r ?? '', kind: 'same' })
    else if (l === undefined) rows.push({ ln: i + 1, left: '', right: r ?? '', kind: 'add' })
    else if (r === undefined) rows.push({ ln: i + 1, left: l, right: '', kind: 'del' })
    else rows.push({ ln: i + 1, left: l, right: r, kind: 'mod' })
  }
  return rows
})

// ── 9. WebSocket / SSE 连接 ──
const wsMode = ref<'ws' | 'sse'>('ws')
const wsUrl = ref('wss://echo.websocket.events')
const wsMessage = ref('{"ping": "hello xboard"}')
const wsConnected = ref(false)
const wsLogs = ref<Array<{ at: string; dir: 'sys' | 'in' | 'out'; text: string }>>([])
let wsSock: WebSocket | null = null
let sseSource: EventSource | null = null

function pushWsLog(dir: 'sys' | 'in' | 'out', text: string) {
  wsLogs.value.unshift({ at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), dir, text })
  if (wsLogs.value.length > 200) wsLogs.value.pop()
}

function disconnectWs() {
  if (wsSock) {
    wsSock.onopen = null
    wsSock.onmessage = null
    wsSock.onerror = null
    wsSock.onclose = null
    wsSock.close()
    wsSock = null
  }
  if (sseSource) {
    sseSource.onmessage = null
    sseSource.onerror = null
    sseSource.close()
    sseSource = null
  }
  wsConnected.value = false
}

function connectWs() {
  disconnectWs()
  const url = wsUrl.value.trim()
  if (!url) return
  if (wsMode.value === 'ws') {
    try {
      const sock = new WebSocket(url)
      wsSock = sock
      pushWsLog('sys', `正在连接 ${url} ...`)
      sock.onopen = () => {
        if (wsSock !== sock) return
        wsConnected.value = true
        pushWsLog('sys', 'WebSocket 已连接')
      }
      sock.onmessage = (ev) => {
        if (wsSock !== sock) return
        pushWsLog('in', String(ev.data))
      }
      sock.onerror = () => {
        if (wsSock !== sock) return
        pushWsLog('sys', 'WebSocket 发生错误')
      }
      sock.onclose = (ev) => {
        if (wsSock !== sock) return
        wsConnected.value = false
        pushWsLog('sys', `连接已关闭 (code=${ev.code})`)
      }
    } catch (e) {
      pushWsLog('sys', `连接失败: ${e}`)
    }
  } else {
    try {
      const es = new EventSource(url)
      sseSource = es
      wsConnected.value = true
      pushWsLog('sys', `正在订阅 SSE: ${url}`)
      es.onmessage = (ev) => {
        if (sseSource !== es) return
        pushWsLog('in', String(ev.data))
      }
      es.onerror = () => {
        if (sseSource !== es) return
        if (es.readyState === EventSource.CLOSED) wsConnected.value = false
        pushWsLog('sys', 'SSE 连接中断或出错')
      }
    } catch (e) {
      pushWsLog('sys', `订阅失败: ${e}`)
    }
  }
}

function sendWs() {
  if (!wsSock || wsSock.readyState !== WebSocket.OPEN) {
    message.warning('WebSocket 尚未连接')
    return
  }
  wsSock.send(wsMessage.value)
  pushWsLog('out', wsMessage.value)
}

onUnmounted(() => disconnectWs())

// ── 10. 文件信息 & Hash ──
const fileInfo = ref<{ name: string; size: number; type: string; lastModified: string; sha256: string; sha1: string } | null>(null)
const fileHashing = ref(false)
function bufToHex(buf: ArrayBuffer) {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function onPickFile(ev: Event) {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  if (f.size > 200 * 1024 * 1024) {
    message.warning('文件超过 200MB，浏览器内计算 Hash 可能较慢或内存不足')
    return
  }
  fileHashing.value = true
  try {
    const buf = await f.arrayBuffer()
    const [sha256, sha1] = await Promise.all([
      crypto.subtle.digest('SHA-256', buf).then(bufToHex),
      crypto.subtle.digest('SHA-1', buf).then(bufToHex),
    ])
    fileInfo.value = {
      name: f.name,
      size: f.size,
      type: f.type || 'application/octet-stream',
      lastModified: new Date(f.lastModified).toLocaleString('zh-CN', { hour12: false }),
      sha256,
      sha1,
    }
  } catch (e) {
    message.error(`计算文件 Hash 失败: ${e}`)
  } finally {
    fileHashing.value = false
  }
}
</script>

<template>
  <div class="kit-wrap xb-scroll">
    <!-- JSON 解析 -->
    <template v-if="props.tool === 'dev-json'">
      <div class="kit-head">
        <h3>JSON 解析与格式化</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="formatJson(2)">格式化（2 空格）</NButton>
          <NButton size="small" @click="formatJson(0)">压缩</NButton>
          <NButton size="small" @click="escapeJson">转义</NButton>
          <NButton size="small" @click="unescapeJson">去转义</NButton>
        </div>
      </div>
      <p v-if="jsonError" class="err-tip">{{ jsonError }}</p>
      <div class="split-2 tool-editors">
        <ToolTextPanel v-model="jsonInput" label="JSON 输入" />
        <ToolTextPanel v-model="jsonOutput" label="处理结果" readonly placeholder="选择上方操作后，结果将显示在这里" />
      </div>
    </template>

    <!-- GIT 备忘录 -->
    <template v-else-if="props.tool === 'dev-git'">
      <div class="kit-head">
        <h3>Git 常用命令备忘录</h3>
        <NInput v-model:value="gitQuery" size="small" clearable placeholder="搜索命令或说明..." style="width: 240px" />
      </div>
      <div class="cheat-list">
        <div v-for="item in filteredGit" :key="item.cmd" class="cheat-row" @click="copyText(item.cmd)">
          <NTag size="tiny" :bordered="false">{{ item.group }}</NTag>
          <code class="cheat-cmd">{{ item.cmd }}</code>
          <span class="cheat-desc">{{ item.desc }}</span>
          <NIcon size="14" class="copy-ico"><CopyOutline /></NIcon>
        </div>
      </div>
    </template>

    <!-- 正则备忘录 -->
    <template v-else-if="props.tool === 'dev-regex-cheat'">
      <div class="kit-head">
        <h3>正则表达式备忘录</h3>
        <NInput v-model:value="regexCheatQuery" size="small" clearable placeholder="搜索规则..." style="width: 240px" />
      </div>
      <div class="cheat-list">
        <div v-for="item in filteredRegexCheats" :key="item.name" class="cheat-row" @click="copyText(item.pattern)">
          <NTag size="tiny" :bordered="false">{{ item.group }}</NTag>
          <span class="cheat-name">{{ item.name }}</span>
          <code class="cheat-cmd">{{ item.pattern }}</code>
          <NIcon size="14" class="copy-ico"><CopyOutline /></NIcon>
        </div>
      </div>
    </template>

    <!-- 正则测试 -->
    <template v-else-if="props.tool === 'dev-regex-test'">
      <div class="kit-head">
        <h3>正则表达式测试</h3>
        <NTag size="small" type="success" :bordered="false">匹配 {{ regexResult.matches.length }} 处</NTag>
      </div>
      <div class="row-gap">
        <NInput v-model:value="regexPattern" size="small" placeholder="输入正则表达式..." style="flex: 1" />
        <NInput v-model:value="regexFlags" size="small" placeholder="flags (gim)" style="width: 90px" />
      </div>
      <p v-if="regexResult.error" class="err-tip">{{ regexResult.error }}</p>
      <NInput v-model:value="regexText" type="textarea" :rows="6" class="mono-area" placeholder="输入待测试文本..." />
      <div class="sub-box">
        <div class="sub-title">匹配结果</div>
        <div v-if="regexResult.matches.length === 0" class="muted">无匹配项</div>
        <div v-for="(m, idx) in regexResult.matches" :key="idx" class="match-item">
          <NTag size="tiny" type="primary" :bordered="false">#{{ idx + 1 }} @{{ m.index }}</NTag>
          <code>{{ m.full }}</code>
          <span v-if="m.groups.length" class="muted">分组: {{ m.groups.join(' | ') }}</span>
        </div>
      </div>
      <div class="row-gap">
        <NInput v-model:value="regexReplace" size="small" placeholder="替换模板（如 $1）" style="width: 260px" />
        <NButton size="small" quaternary @click="copyText(regexResult.replaced)">复制替换结果</NButton>
      </div>
      <NInput :value="regexResult.replaced" type="textarea" :rows="4" class="mono-area" readonly />
    </template>

    <!-- URL 请求计时分析 -->
    <template v-else-if="props.tool === 'dev-req-time'">
      <div class="kit-head">
        <h3>URL 请求计时分析</h3>
      </div>
      <div class="row-gap">
        <NInput v-model:value="timingUrl" size="small" placeholder="https://example.com" @keyup.enter="runTiming" />
        <NButton size="small" type="primary" :loading="timingLoading" @click="runTiming">分析耗时</NButton>
      </div>
      <div v-if="timingResult" class="sub-box">
        <p v-if="timingResult.error" class="err-tip">{{ timingResult.error }}</p>
        <template v-else>
          <div class="stat-grid">
            <div class="stat-card"><span class="muted">HTTP 状态</span><strong>{{ timingResult.status }}</strong></div>
            <div class="stat-card"><span class="muted">总耗时</span><strong>{{ timingResult.totalMs }} ms</strong></div>
            <div class="stat-card"><span class="muted">响应体积</span><strong>{{ (timingResult.size / 1024).toFixed(2) }} KB</strong></div>
          </div>
          <div class="sub-title" style="margin-top: 12px">响应头</div>
          <div v-for="[k, v] in timingResult.headers" :key="k" class="kv-row">
            <span class="kv-k">{{ k }}</span>
            <span class="kv-v">{{ v }}</span>
          </div>
        </template>
      </div>
    </template>

    <!-- Chmod 计算器 -->
    <template v-else-if="props.tool === 'dev-chmod'">
      <div class="kit-head">
        <h3>Linux Chmod 权限计算器</h3>
        <div class="kit-actions">
          <NButton v-for="p in ['755', '644', '777', '600', '700']" :key="p" size="tiny" @click="setChmodPreset(p)">
            {{ p }}
          </NButton>
        </div>
      </div>
      <div class="stat-grid">
        <div class="stat-card clickable" @click="copyText(chmodOctal)">
          <span class="muted">八进制权限</span>
          <strong>{{ chmodOctal }}</strong>
        </div>
        <div class="stat-card clickable" @click="copyText(chmodSym)">
          <span class="muted">符号表示</span>
          <strong>{{ chmodSym }}</strong>
        </div>
        <div class="stat-card clickable" @click="copyText(`chmod ${chmodOctal} file`)">
          <span class="muted">示例命令（点击复制）</span>
          <code>chmod {{ chmodOctal }} file</code>
        </div>
      </div>
      <table class="chmod-table">
        <thead>
          <tr><th>角色</th><th>读取 (4)</th><th>写入 (2)</th><th>执行 (1)</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>所有者 (Owner)</td>
            <td><NCheckbox v-model:checked="chmod.ur" /></td>
            <td><NCheckbox v-model:checked="chmod.uw" /></td>
            <td><NCheckbox v-model:checked="chmod.ux" /></td>
          </tr>
          <tr>
            <td>所属组 (Group)</td>
            <td><NCheckbox v-model:checked="chmod.gr" /></td>
            <td><NCheckbox v-model:checked="chmod.gw" /></td>
            <td><NCheckbox v-model:checked="chmod.gx" /></td>
          </tr>
          <tr>
            <td>其他用户 (Public)</td>
            <td><NCheckbox v-model:checked="chmod.or" /></td>
            <td><NCheckbox v-model:checked="chmod.ow" /></td>
            <td><NCheckbox v-model:checked="chmod.ox" /></td>
          </tr>
        </tbody>
      </table>
    </template>

    <!-- Cron 表达式解析器 -->
    <template v-else-if="props.tool === 'dev-cron'">
      <div class="kit-head">
        <h3>Cron 表达式解析器</h3>
        <div class="kit-actions">
          <NButton v-for="p in CRON_PRESETS" :key="p.expr" size="tiny" @click="cronExpr = p.expr">{{ p.label }}</NButton>
        </div>
      </div>
      <NInput v-model:value="cronExpr" size="medium" class="mono-input" placeholder="分 时 日 月 周，如 */15 * * * *" />
      <p v-if="cronParsed.error" class="err-tip">{{ cronParsed.error }}</p>
      <div v-else class="sub-box">
        <div class="sub-title">字段拆解：{{ cronParsed.summary }}</div>
        <div class="sub-title" style="margin-top: 10px">接下来 10 次触发时间</div>
        <div v-for="(t, i) in cronParsed.nextRuns" :key="i" class="kv-row">
          <span class="kv-k">#{{ i + 1 }}</span>
          <code class="kv-v">{{ t }}</code>
        </div>
      </div>
    </template>

    <!-- Diff 差异对比 -->
    <template v-else-if="props.tool === 'dev-diff'">
      <div class="kit-head"><h3>Diff 文本差异对比</h3></div>
      <div class="split-2">
        <NInput v-model:value="diffLeft" type="textarea" :rows="9" class="mono-area" placeholder="原始文本..." />
        <NInput v-model:value="diffRight" type="textarea" :rows="9" class="mono-area" placeholder="目标文本..." />
      </div>
      <div class="diff-box">
        <div v-for="row in diffLines" :key="row.ln" class="diff-row" :class="row.kind">
          <span class="diff-ln">{{ row.ln }}</span>
          <code class="diff-col">{{ row.left }}</code>
          <code class="diff-col">{{ row.right }}</code>
        </div>
      </div>
    </template>

    <!-- WebSocket / SSE 连接 -->
    <template v-else-if="props.tool === 'dev-ws'">
      <div class="kit-head">
        <h3>WebSocket / SSE 调试</h3>
        <NRadioGroup v-model:value="wsMode" size="small" :disabled="wsConnected">
          <NRadioButton value="ws">WebSocket</NRadioButton>
          <NRadioButton value="sse">SSE</NRadioButton>
        </NRadioGroup>
      </div>
      <div class="row-gap">
        <NInput v-model:value="wsUrl" size="small" placeholder="wss://... 或 https://.../events" :disabled="wsConnected" />
        <NButton v-if="!wsConnected" size="small" type="primary" @click="connectWs">
          <template #icon><NIcon><PlayOutline /></NIcon></template>连接
        </NButton>
        <NButton v-else size="small" type="error" @click="disconnectWs">
          <template #icon><NIcon><StopOutline /></NIcon></template>断开
        </NButton>
        <NButton size="small" quaternary @click="wsLogs = []">
          <template #icon><NIcon><TrashOutline /></NIcon></template>清空
        </NButton>
      </div>
      <div v-if="wsMode === 'ws'" class="row-gap">
        <NInput v-model:value="wsMessage" size="small" placeholder="输入发送消息..." @keyup.enter="sendWs" />
        <NButton size="small" :disabled="!wsConnected" @click="sendWs">发送</NButton>
      </div>
      <div class="ws-log-box">
        <div v-if="wsLogs.length === 0" class="muted">连接后将在此显示实时收发消息</div>
        <div v-for="(l, idx) in wsLogs" :key="idx" class="ws-line" :class="l.dir">
          <span class="ws-time">{{ l.at }}</span>
          <NTag size="tiny" :type="l.dir === 'in' ? 'success' : l.dir === 'out' ? 'info' : 'default'" :bordered="false">
            {{ l.dir === 'in' ? '收到' : l.dir === 'out' ? '发送' : '系统' }}
          </NTag>
          <code>{{ l.text }}</code>
        </div>
      </div>
    </template>

    <!-- 文件信息 & Hash -->
    <template v-else-if="props.tool === 'dev-file-info'">
      <div class="kit-head"><h3>文件信息与校验值</h3></div>
      <label class="file-drop">
        <input type="file" style="display: none" @change="onPickFile" />
        <span>{{ fileHashing ? '正在计算 Hash...' : '点击选择本地文件查看元信息与 SHA-256 / SHA-1' }}</span>
      </label>
      <div v-if="fileInfo" class="sub-box">
        <div class="kv-row"><span class="kv-k">文件名</span><span class="kv-v">{{ fileInfo.name }}</span></div>
        <div class="kv-row"><span class="kv-k">大小</span><span class="kv-v">{{ fileInfo.size.toLocaleString() }} 字节 ({{ (fileInfo.size / 1024).toFixed(2) }} KB)</span></div>
        <div class="kv-row"><span class="kv-k">MIME 类型</span><span class="kv-v">{{ fileInfo.type }}</span></div>
        <div class="kv-row"><span class="kv-k">修改时间</span><span class="kv-v">{{ fileInfo.lastModified }}</span></div>
        <div class="kv-row clickable" @click="copyText(fileInfo.sha256)"><span class="kv-k">SHA-256</span><code class="kv-v">{{ fileInfo.sha256 }}</code></div>
        <div class="kv-row clickable" @click="copyText(fileInfo.sha1)"><span class="kv-k">SHA-1</span><code class="kv-v">{{ fileInfo.sha1 }}</code></div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.kit-wrap {
  height: 100%;
  padding: 18px 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--xb-text);
}
.kit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.kit-head h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.kit-actions, .row-gap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.split-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.mono-area :deep(textarea), .mono-input :deep(input) {
  font-family: 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
  font-size: 12px;
}
.err-tip {
  margin: 0;
  color: #ef4444;
  font-size: 12px;
}
.muted {
  color: var(--xb-text-muted);
  font-size: 12px;
}
.cheat-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cheat-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 8px;
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  cursor: pointer;
}
.cheat-row:hover {
  border-color: var(--xb-primary-border);
}
.cheat-name {
  font-size: 13px;
  font-weight: 500;
  min-width: 150px;
}
.cheat-cmd {
  font-family: 'Cascadia Code', Consolas, monospace;
  font-size: 12px;
  color: var(--xb-primary);
  flex: 1;
  word-break: break-all;
}
.cheat-desc {
  font-size: 12px;
  color: var(--xb-text-secondary);
}
.copy-ico {
  color: var(--xb-text-muted);
  flex-shrink: 0;
}
.sub-box {
  padding: 12px 14px;
  border-radius: 9px;
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sub-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--xb-text-secondary);
}
.match-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.stat-card {
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--xb-surface-inset);
  border: 1px solid var(--xb-border-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.stat-card strong {
  font-size: 20px;
  font-family: ui-monospace, Consolas, monospace;
}
.clickable {
  cursor: pointer;
}
.kv-row {
  display: flex;
  gap: 12px;
  font-size: 12px;
  padding: 4px 0;
  border-bottom: 1px solid var(--xb-border-soft);
}
.kv-row:last-child { border-bottom: none; }
.kv-k {
  width: 130px;
  flex-shrink: 0;
  color: var(--xb-text-secondary);
}
.kv-v {
  flex: 1;
  word-break: break-all;
}
.chmod-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  border-radius: 8px;
  overflow: hidden;
}
.chmod-table th, .chmod-table td {
  padding: 10px 14px;
  text-align: left;
  border-bottom: 1px solid var(--xb-border-soft);
  font-size: 13px;
}
.diff-box {
  border: 1px solid var(--xb-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--xb-surface);
}
.diff-row {
  display: grid;
  grid-template-columns: 40px 1fr 1fr;
  gap: 8px;
  padding: 4px 10px;
  font-size: 12px;
  border-bottom: 1px solid var(--xb-border-soft);
}
.diff-row.mod { background: rgba(245, 158, 11, 0.14); }
.diff-row.add { background: rgba(16, 185, 129, 0.14); }
.diff-row.del { background: rgba(239, 68, 68, 0.14); }
.diff-ln { color: var(--xb-text-muted); font-family: monospace; }
.diff-col { white-space: pre-wrap; word-break: break-all; font-family: 'Cascadia Code', Consolas, monospace; }
.ws-log-box {
  flex: 1;
  min-height: 260px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ws-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
}
.ws-time { color: var(--xb-text-muted); font-family: monospace; }
.file-drop {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 96px;
  border: 1.5px dashed var(--xb-border);
  border-radius: 10px;
  background: var(--xb-surface);
  color: var(--xb-text-secondary);
  cursor: pointer;
  font-size: 13px;
}
.file-drop:hover { border-color: var(--xb-primary); color: var(--xb-primary); }
</style>
