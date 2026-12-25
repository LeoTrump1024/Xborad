<script setup lang="ts">
import ToolTextPanel from '@/components/ToolTextPanel.vue'
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { CopyOutline, RefreshOutline } from '@vicons/ionicons5'
import { NButton, NCheckbox, NIcon, NInput, NInputNumber, NRadioButton, NRadioGroup, NTag, useMessage } from 'naive-ui'

const props = defineProps<{ tool: string }>()
const message = useMessage()

function copyText(text: string) {
  if (!text) return
  void navigator.clipboard.writeText(text).then(() => message.success('已复制'))
}

function bufToHex(buf: ArrayBuffer) {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function bytesToBase64(bytes: Uint8Array) {
  let bin = ''
  bytes.forEach((b) => { bin += String.fromCharCode(b) })
  return btoa(bin)
}

function base64ToBytes(b64: string) {
  const bin = atob(b64.trim())
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ── 加密 1: Token 生成器 ──
const tokenLen = ref(32)
const tokenOpts = ref({ upper: true, lower: true, digits: true, symbols: false })
const tokenOutput = ref('')
function genToken() {
  let chars = ''
  if (tokenOpts.value.upper) chars += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  if (tokenOpts.value.lower) chars += 'abcdefghijklmnopqrstuvwxyz'
  if (tokenOpts.value.digits) chars += '0123456789'
  if (tokenOpts.value.symbols) chars += '!@#$%^&*_-+=?'
  if (!chars) chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const arr = new Uint32Array(Math.max(4, Math.min(256, tokenLen.value || 32)))
  crypto.getRandomValues(arr)
  tokenOutput.value = Array.from(arr, (n) => chars[n % chars.length]).join('')
}
function genUuid() {
  tokenOutput.value = crypto.randomUUID()
}

// ── 加密 2: 文本 Hash ──
const hashInput = ref('hello xboard')
const hashes = ref<Record<string, string>>({})
async function computeHashes() {
  const data = new TextEncoder().encode(hashInput.value)
  const algos = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const
  const entries = await Promise.all(
    algos.map(async (alg) => [alg, bufToHex(await crypto.subtle.digest(alg, data))] as const),
  )
  hashes.value = Object.fromEntries(entries)
}
watch(hashInput, () => { void computeHashes() }, { immediate: true })

// ── 加密 3: AES-GCM 文本加解密 ──
const aesSecret = ref('xboard-secret-key')
const aesPlain = ref('敏感配置内容')
const aesCipher = ref('')
async function deriveAesKey(pass: string) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pass))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}
async function doAesEncrypt() {
  try {
    const key = await deriveAesKey(aesSecret.value)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(aesPlain.value)))
    const combined = new Uint8Array(iv.length + enc.length)
    combined.set(iv, 0)
    combined.set(enc, iv.length)
    aesCipher.value = bytesToBase64(combined)
  } catch (e) {
    message.error(`加密失败: ${e}`)
  }
}
async function doAesDecrypt() {
  try {
    const key = await deriveAesKey(aesSecret.value)
    const combined = base64ToBytes(aesCipher.value)
    const iv = combined.slice(0, 12)
    const data = combined.slice(12)
    const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
    aesPlain.value = new TextDecoder().decode(dec)
  } catch {
    message.error('解密失败：请检查密文与密钥是否正确')
  }
}

// ── 加密 4: RSA 密钥对生成 ──
const rsaBits = ref(2048)
const rsaLoading = ref(false)
const rsaPublic = ref('')
const rsaPrivate = ref('')
function toPem(label: string, buf: ArrayBuffer) {
  const b64 = bytesToBase64(new Uint8Array(buf))
  const lines = b64.match(/.{1,64}/g) || []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`
}
async function genRsaKeys() {
  rsaLoading.value = true
  try {
    const kp = await crypto.subtle.generateKey(
      { name: 'RSA-OAEP', modulusLength: rsaBits.value, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['encrypt', 'decrypt'],
    )
    rsaPublic.value = toPem('PUBLIC KEY', await crypto.subtle.exportKey('spki', kp.publicKey))
    rsaPrivate.value = toPem('PRIVATE KEY', await crypto.subtle.exportKey('pkcs8', kp.privateKey))
  } finally {
    rsaLoading.value = false
  }
}

// ── 转换器 1: 时间戳转换 ──
const nowMs = ref(Date.now())
const tsInput = ref(String(Math.floor(Date.now() / 1000)))
const dateInput = ref(new Date().toISOString().slice(0, 19).replace('T', ' '))
let tsTimer: number | undefined
const tsConverted = computed(() => {
  const n = Number(tsInput.value.trim())
  if (!tsInput.value.trim() || Number.isNaN(n)) return null
  const ms = Math.abs(n) < 1e12 ? n * 1000 : n
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  return { local: d.toLocaleString('zh-CN', { hour12: false }), iso: d.toISOString(), utc: d.toUTCString(), sec: Math.floor(ms / 1000), ms }
})
const dateConverted = computed(() => {
  const d = new Date(dateInput.value.trim())
  if (Number.isNaN(d.getTime())) return null
  return { sec: Math.floor(d.getTime() / 1000), ms: d.getTime() }
})

// ── 转换器 2: Base64 字符串 ──
const b64Plain = ref('Hello Xboard 你好！')
const b64Encoded = ref('')
function encodeB64() {
  b64Encoded.value = bytesToBase64(new TextEncoder().encode(b64Plain.value))
}
function decodeB64() {
  try {
    b64Plain.value = new TextDecoder().decode(base64ToBytes(b64Encoded.value))
  } catch {
    message.error('Base64 解码失败')
  }
}

// ── 转换器 3: Base64 文件转换 ──
const b64FileOut = ref('')
const b64FileName = ref('')
function onPickB64File(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0]
  if (!f) return
  b64FileName.value = f.name
  const reader = new FileReader()
  reader.onload = () => { b64FileOut.value = String(reader.result || '') }
  reader.readAsDataURL(f)
}

// ── 转换器 4: URL 编解码 ──
const urlRaw = ref('https://example.com/search?q=你好世界&tag=dev')
const urlEnc = ref('')
function doUrlEncode() { urlEnc.value = encodeURIComponent(urlRaw.value) }
function doUrlDecode() {
  try { urlRaw.value = decodeURIComponent(urlEnc.value) } catch { message.error('URL 解码失败') }
}

// ── 转换器 5: HTML 转义 ──
const htmlRaw = ref('<div class="card">Hello & "Xboard"</div>')
const htmlEsc = ref('')
function doHtmlEscape() {
  htmlEsc.value = htmlRaw.value
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
function doHtmlUnescape() {
  const doc = new DOMParser().parseFromString(htmlEsc.value, 'text/html')
  htmlRaw.value = doc.documentElement.textContent || ''
}

// ── 转换器 6: Markdown 预览 ──
const mdInput = ref('# Xboard 工具箱\n\n支持 **粗体**、*斜体*、`行内代码` 与列表：\n\n- Nginx / MySQL / Redis 一键管理\n- AI 编码与开发工具箱\n\n```bash\nnpm run tauri dev\n```')
const mdHtml = computed(() => {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return esc(mdInput.value)
    .replace(/```[\w-]*\n([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^- (.*)$/gm, '<li>$1</li>')
    .replace(/\n/g, '<br/>')
})

// ── Web 1: JWT 解析器 ──
const jwtInput = ref('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6Ilhib2FyZCIsImlhdCI6MTUxNjIzOTAyMn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
const jwtDecoded = computed(() => {
  const parts = jwtInput.value.trim().split('.')
  if (parts.length < 2) return { error: '请输入有效的 JWT（三段式，以 . 分隔）', header: '', payload: '', expired: null as boolean | null }
  try {
    const decPart = (s: string) => {
      const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
      return JSON.parse(new TextDecoder().decode(base64ToBytes(pad)))
    }
    const header = decPart(parts[0])
    const payload = decPart(parts[1])
    const expired = typeof payload.exp === 'number' ? payload.exp * 1000 < Date.now() : null
    return { error: '', header: JSON.stringify(header, null, 2), payload: JSON.stringify(payload, null, 2), expired }
  } catch (e) {
    return { error: `解析失败: ${e}`, header: '', payload: '', expired: null as boolean | null }
  }
})

// ── Web 2: URL 解析器 ──
const parseUrlInput = ref('https://example.com:443/api/cloud/plans?tier=pro&lang=zh-CN#pricing')
const parsedUrl = computed(() => {
  try {
    const u = new URL(parseUrlInput.value.trim())
    const params: Array<[string, string]> = []
    u.searchParams.forEach((v, k) => params.push([k, v]))
    return { error: '', protocol: u.protocol, host: u.hostname, port: u.port || '(默认)', pathname: u.pathname, hash: u.hash || '-', params }
  } catch (e) {
    return { error: String(e), protocol: '', host: '', port: '', pathname: '', hash: '', params: [] as Array<[string, string]> }
  }
})

// ── Web 3: HTTP 状态码速查 ──
const statusQuery = ref('')
const HTTP_STATUSES = [
  ['100', 'Continue', '继续发送请求主体'],
  ['101', 'Switching Protocols', '协议切换（如升级 WebSocket）'],
  ['200', 'OK', '请求成功'],
  ['201', 'Created', '资源已成功创建'],
  ['204', 'No Content', '处理成功但无返回内容'],
  ['301', 'Moved Permanently', '永久重定向'],
  ['302', 'Found', '临时重定向'],
  ['304', 'Not Modified', '资源未修改，使用缓存'],
  ['400', 'Bad Request', '请求参数或语法错误'],
  ['401', 'Unauthorized', '未认证或 Token 无效'],
  ['403', 'Forbidden', '已认证但无权限访问'],
  ['404', 'Not Found', '请求的资源不存在'],
  ['405', 'Method Not Allowed', '请求方法不被允许'],
  ['409', 'Conflict', '资源状态冲突'],
  ['413', 'Payload Too Large', '请求体过大'],
  ['422', 'Unprocessable Entity', '参数校验未通过'],
  ['429', 'Too Many Requests', '请求频率超限（限流）'],
  ['500', 'Internal Server Error', '服务器内部错误'],
  ['502', 'Bad Gateway', '上游网关返回无效响应'],
  ['503', 'Service Unavailable', '服务暂时不可用或维护中'],
  ['504', 'Gateway Timeout', '上游网关响应超时'],
]
const filteredStatuses = computed(() => {
  const q = statusQuery.value.trim().toLowerCase()
  if (!q) return HTTP_STATUSES
  return HTTP_STATUSES.filter(([c, n, d]) => c.includes(q) || n.toLowerCase().includes(q) || d.includes(q))
})

// ── Web 4: MIME 类型速查 ──
const mimeQuery = ref('')
const MIME_LIST = [
  ['.json', 'application/json', 'JSON 数据'],
  ['.html', 'text/html', 'HTML 网页'],
  ['.css', 'text/css', '样式表'],
  ['.js', 'application/javascript', 'JavaScript 脚本'],
  ['.svg', 'image/svg+xml', 'SVG 矢量图'],
  ['.png', 'image/png', 'PNG 图片'],
  ['.jpg', 'image/jpeg', 'JPEG 图片'],
  ['.webp', 'image/webp', 'WebP 图片'],
  ['.pdf', 'application/pdf', 'PDF 文档'],
  ['.zip', 'application/zip', 'ZIP 压缩包'],
  ['.mp4', 'video/mp4', 'MP4 视频'],
  ['.mp3', 'audio/mpeg', 'MP3 音频'],
  ['.woff2', 'font/woff2', 'WOFF2 字体'],
  ['.xml', 'application/xml', 'XML 文档'],
  ['.csv', 'text/csv', 'CSV 表格'],
  ['.wasm', 'application/wasm', 'WebAssembly'],
]
const filteredMimes = computed(() => {
  const q = mimeQuery.value.trim().toLowerCase()
  if (!q) return MIME_LIST
  return MIME_LIST.filter(([ext, mime, desc]) => ext.includes(q) || mime.includes(q) || desc.includes(q))
})

// ── Web 5: 键盘 Keycode 信息 ──
const lastKey = ref<{ key: string; code: string; keyCode: number; ctrl: boolean; alt: boolean; shift: boolean; meta: boolean } | null>(null)
const isViewActive = ref(true)
function onKeyDown(e: KeyboardEvent) {
  if (!isViewActive.value || props.tool !== 'web-keycode') return
  e.preventDefault()
  lastKey.value = { key: e.key, code: e.code, keyCode: e.keyCode, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey }
}

// ── 媒体: Wi-Fi 二维码生成 ──
const wifiSsid = ref('MyWiFi')
const wifiPass = ref('12345678')
const wifiEnc = ref<'WPA' | 'WEP' | 'nopass'>('WPA')
const wifiHidden = ref(false)
const wifiQrDataUrl = ref('')
async function updateWifiQr() {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1')
  const payload = `WIFI:T:${wifiEnc.value};S:${esc(wifiSsid.value)};P:${esc(wifiPass.value)};H:${wifiHidden.value ? 'true' : 'false'};;`
  try {
    wifiQrDataUrl.value = await QRCode.toDataURL(payload, { width: 240, margin: 2 })
  } catch {
    wifiQrDataUrl.value = ''
  }
}
watch([wifiSsid, wifiPass, wifiEnc, wifiHidden], () => { void updateWifiQr() }, { immediate: true })

onMounted(() => {
  genToken()
  tsTimer = window.setInterval(() => {
    if (isViewActive.value) nowMs.value = Date.now()
  }, 1000)
  window.addEventListener('keydown', onKeyDown)
})
onActivated(() => {
  isViewActive.value = true
  nowMs.value = Date.now()
})
onDeactivated(() => {
  isViewActive.value = false
})
onUnmounted(() => {
  if (tsTimer) clearInterval(tsTimer)
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <div class="kit-wrap xb-scroll">
    <!-- Token 生成器 -->
    <template v-if="props.tool === 'crypto-token'">
      <div class="kit-head">
        <h3>Token / 随机密钥生成器</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="genToken">
            <template #icon><NIcon><RefreshOutline /></NIcon></template>生成 Token
          </NButton>
          <NButton size="small" @click="genUuid">生成 UUID v4</NButton>
          <NButton size="small" quaternary @click="copyText(tokenOutput)">
            <template #icon><NIcon><CopyOutline /></NIcon></template>复制
          </NButton>
        </div>
      </div>
      <div class="row-gap">
        <span class="muted">长度</span>
        <NInputNumber v-model:value="tokenLen" size="small" :min="4" :max="256" style="width: 100px" />
        <NCheckbox v-model:checked="tokenOpts.upper">大写 A-Z</NCheckbox>
        <NCheckbox v-model:checked="tokenOpts.lower">小写 a-z</NCheckbox>
        <NCheckbox v-model:checked="tokenOpts.digits">数字 0-9</NCheckbox>
        <NCheckbox v-model:checked="tokenOpts.symbols">符号</NCheckbox>
      </div>
      <NInput v-model:value="tokenOutput" type="textarea" :rows="4" class="mono-area" readonly />
    </template>

    <!-- 文本 Hash -->
    <template v-else-if="props.tool === 'crypto-hash'">
      <div class="kit-head"><h3>文本 Hash 摘要计算</h3></div>
      <NInput v-model:value="hashInput" type="textarea" :rows="5" class="mono-area" placeholder="输入文本实时计算..." />
      <div class="sub-box">
        <div v-for="(val, alg) in hashes" :key="alg" class="kv-row clickable" @click="copyText(val)">
          <span class="kv-k">{{ alg }}</span>
          <code class="kv-v">{{ val }}</code>
        </div>
      </div>
    </template>

    <!-- AES-GCM 加解密 -->
    <template v-else-if="props.tool === 'crypto-aes'">
      <div class="kit-head">
        <h3>AES-256-GCM 文本加解密</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="doAesEncrypt">加密 <span class="direction">→</span></NButton>
          <NButton size="small" @click="doAesDecrypt"><span class="direction">←</span> 解密</NButton>
        </div>
      </div>
      <NInput v-model:value="aesSecret" size="small" placeholder="输入加解密密钥..." />
      <div class="split-2 tool-editors">
        <ToolTextPanel v-model="aesPlain" label="明文" />
        <ToolTextPanel v-model="aesCipher" label="Base64 密文" />
      </div>
    </template>

    <!-- RSA 密钥对 -->
    <template v-else-if="props.tool === 'crypto-rsa'">
      <div class="kit-head">
        <h3>RSA 密钥对生成</h3>
        <div class="kit-actions">
          <NRadioGroup v-model:value="rsaBits" size="small">
            <NRadioButton :value="2048">2048 bit</NRadioButton>
            <NRadioButton :value="4096">4096 bit</NRadioButton>
          </NRadioGroup>
          <NButton size="small" type="primary" :loading="rsaLoading" @click="genRsaKeys">生成密钥对</NButton>
        </div>
      </div>
      <div class="split-2">
        <div class="col-box">
          <div class="row-between"><span class="muted">公钥 (SPKI PEM)</span><NButton size="tiny" quaternary @click="copyText(rsaPublic)">复制</NButton></div>
          <NInput :value="rsaPublic" type="textarea" :rows="14" class="mono-area" readonly />
        </div>
        <div class="col-box">
          <div class="row-between"><span class="muted">私钥 (PKCS#8 PEM)</span><NButton size="tiny" quaternary @click="copyText(rsaPrivate)">复制</NButton></div>
          <NInput :value="rsaPrivate" type="textarea" :rows="14" class="mono-area" readonly />
        </div>
      </div>
    </template>

    <!-- 时间戳转换 -->
    <template v-else-if="props.tool === 'conv-timestamp'">
      <div class="kit-head"><h3>时间戳转换</h3></div>
      <div class="stat-grid">
        <div class="stat-card clickable" @click="copyText(String(Math.floor(nowMs / 1000)))">
          <span class="muted">当前 Unix 秒（点击复制）</span>
          <strong>{{ Math.floor(nowMs / 1000) }}</strong>
        </div>
        <div class="stat-card clickable" @click="copyText(String(nowMs))">
          <span class="muted">当前 Unix 毫秒</span>
          <strong>{{ nowMs }}</strong>
        </div>
      </div>
      <div class="sub-box">
        <span class="muted">时间戳 → 日期时间</span>
        <NInput v-model:value="tsInput" size="small" placeholder="输入 10 位秒或 13 位毫秒..." />
        <template v-if="tsConverted">
          <div class="kv-row"><span class="kv-k">本地时间</span><code>{{ tsConverted.local }}</code></div>
          <div class="kv-row"><span class="kv-k">ISO 8601</span><code>{{ tsConverted.iso }}</code></div>
          <div class="kv-row"><span class="kv-k">UTC</span><code>{{ tsConverted.utc }}</code></div>
        </template>
      </div>
      <div class="sub-box">
        <span class="muted">日期时间 → 时间戳</span>
        <NInput v-model:value="dateInput" size="small" placeholder="YYYY-MM-DD HH:mm:ss" />
        <template v-if="dateConverted">
          <div class="kv-row clickable" @click="copyText(String(dateConverted.sec))"><span class="kv-k">秒 (s)</span><code>{{ dateConverted.sec }}</code></div>
          <div class="kv-row clickable" @click="copyText(String(dateConverted.ms))"><span class="kv-k">毫秒 (ms)</span><code>{{ dateConverted.ms }}</code></div>
        </template>
      </div>
    </template>

    <!-- Base64 字符串 -->
    <template v-else-if="props.tool === 'conv-b64-str'">
      <div class="kit-head">
        <h3>Base64 字符串编解码</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="encodeB64">编码 <span class="direction">→</span></NButton>
          <NButton size="small" @click="decodeB64"><span class="direction">←</span> 解码</NButton>
        </div>
      </div>
      <div class="split-2 tool-editors">
        <ToolTextPanel v-model="b64Plain" label="原始文本" />
        <ToolTextPanel v-model="b64Encoded" label="Base64 文本" />
      </div>
    </template>

    <!-- Base64 文件转换 -->
    <template v-else-if="props.tool === 'conv-b64-file'">
      <div class="kit-head">
        <h3>Base64 文件转换</h3>
        <NButton v-if="b64FileOut" size="small" quaternary @click="copyText(b64FileOut)">复制 DataURL</NButton>
      </div>
      <label class="file-drop">
        <input type="file" style="display: none" @change="onPickB64File" />
        <span>{{ b64FileName ? `已选择：${b64FileName}（点击重新选择）` : '点击选择任意文件转换为 Base64 DataURL' }}</span>
      </label>
      <NInput v-model:value="b64FileOut" type="textarea" :rows="12" class="mono-area" readonly placeholder="DataURL 结果..." />
    </template>

    <!-- URL 编解码 -->
    <template v-else-if="props.tool === 'conv-url-encode'">
      <div class="kit-head">
        <h3>URL 编解码</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="doUrlEncode">编码 <span class="direction">→</span></NButton>
          <NButton size="small" @click="doUrlDecode"><span class="direction">←</span> 解码</NButton>
        </div>
      </div>
      <div class="split-2 tool-editors">
        <ToolTextPanel v-model="urlRaw" label="原始 URL" />
        <ToolTextPanel v-model="urlEnc" label="编码结果" />
      </div>
    </template>

    <!-- HTML 转义 -->
    <template v-else-if="props.tool === 'conv-html-escape'">
      <div class="kit-head">
        <h3>HTML 实体转义</h3>
        <div class="kit-actions">
          <NButton size="small" type="primary" @click="doHtmlEscape">转义 <span class="direction">→</span></NButton>
          <NButton size="small" @click="doHtmlUnescape"><span class="direction">←</span> 反转义</NButton>
        </div>
      </div>
      <div class="split-2 tool-editors">
        <ToolTextPanel v-model="htmlRaw" label="HTML 源码" />
        <ToolTextPanel v-model="htmlEsc" label="转义结果" />
      </div>
    </template>

    <!-- Markdown 预览 -->
    <template v-else-if="props.tool === 'conv-markdown'">
      <div class="kit-head"><h3>Markdown 实时预览</h3></div>
      <div class="split-2">
        <NInput v-model:value="mdInput" type="textarea" :rows="20" class="mono-area" />
        <div class="md-preview" v-html="mdHtml" />
      </div>
    </template>

    <!-- JWT 解析器 -->
    <template v-else-if="props.tool === 'web-jwt'">
      <div class="kit-head">
        <h3>JWT 解析器</h3>
        <NTag v-if="jwtDecoded.expired === true" size="small" type="error" :bordered="false">已过期</NTag>
        <NTag v-else-if="jwtDecoded.expired === false" size="small" type="success" :bordered="false">有效期内</NTag>
      </div>
      <NInput v-model:value="jwtInput" type="textarea" :rows="4" class="mono-area" placeholder="粘贴 JWT Token..." />
      <p v-if="jwtDecoded.error" class="err-tip">{{ jwtDecoded.error }}</p>
      <div v-else class="split-2">
        <div class="col-box"><span class="muted">Header</span><NInput :value="jwtDecoded.header" type="textarea" :rows="12" class="mono-area" readonly /></div>
        <div class="col-box"><span class="muted">Payload</span><NInput :value="jwtDecoded.payload" type="textarea" :rows="12" class="mono-area" readonly /></div>
      </div>
    </template>

    <!-- URL 解析器 -->
    <template v-else-if="props.tool === 'web-url-parse'">
      <div class="kit-head"><h3>URL 结构解析器</h3></div>
      <NInput v-model:value="parseUrlInput" size="small" placeholder="输入完整 URL..." />
      <p v-if="parsedUrl.error" class="err-tip">{{ parsedUrl.error }}</p>
      <div v-else class="sub-box">
        <div class="kv-row"><span class="kv-k">Protocol</span><code>{{ parsedUrl.protocol }}</code></div>
        <div class="kv-row"><span class="kv-k">Host</span><code>{{ parsedUrl.host }}</code></div>
        <div class="kv-row"><span class="kv-k">Port</span><code>{{ parsedUrl.port }}</code></div>
        <div class="kv-row"><span class="kv-k">Path</span><code>{{ parsedUrl.pathname }}</code></div>
        <div class="kv-row"><span class="kv-k">Hash</span><code>{{ parsedUrl.hash }}</code></div>
        <div v-if="parsedUrl.params.length" style="margin-top: 8px">
          <div class="muted" style="margin-bottom: 6px">Query 参数</div>
          <div v-for="[k, v] in parsedUrl.params" :key="k" class="kv-row">
            <span class="kv-k">{{ k }}</span><code>{{ v }}</code>
          </div>
        </div>
      </div>
    </template>

    <!-- HTTP 状态码 -->
    <template v-else-if="props.tool === 'web-http-status'">
      <div class="kit-head">
        <h3>HTTP 状态码速查</h3>
        <NInput v-model:value="statusQuery" size="small" clearable placeholder="搜索状态码或说明..." style="width: 240px" />
      </div>
      <div class="sub-box">
        <div v-for="[code, name, desc] in filteredStatuses" :key="code" class="kv-row">
          <NTag size="small" :type="code.startsWith('2') ? 'success' : code.startsWith('4') ? 'warning' : code.startsWith('5') ? 'error' : 'info'" :bordered="false">{{ code }}</NTag>
          <strong style="width: 190px; flex-shrink: 0">{{ name }}</strong>
          <span class="muted">{{ desc }}</span>
        </div>
      </div>
    </template>

    <!-- MIME 类型 -->
    <template v-else-if="props.tool === 'web-mime'">
      <div class="kit-head">
        <h3>MIME 类型速查</h3>
        <NInput v-model:value="mimeQuery" size="small" clearable placeholder="搜索扩展名或 MIME..." style="width: 240px" />
      </div>
      <div class="sub-box">
        <div v-for="[ext, mime, desc] in filteredMimes" :key="ext" class="kv-row clickable" @click="copyText(mime)">
          <strong style="width: 80px">{{ ext }}</strong>
          <code style="flex: 1; color: var(--xb-primary)">{{ mime }}</code>
          <span class="muted">{{ desc }}</span>
        </div>
      </div>
    </template>

    <!-- Keycode 信息 -->
    <template v-else-if="props.tool === 'web-keycode'">
      <div class="kit-head"><h3>键盘 Keycode 实时检测</h3></div>
      <div class="keycode-stage">
        <template v-if="lastKey">
          <div class="big-key">{{ lastKey.key === ' ' ? 'Space' : lastKey.key }}</div>
          <div class="stat-grid" style="width: 100%; max-width: 560px">
            <div class="stat-card"><span class="muted">event.key</span><strong>{{ lastKey.key }}</strong></div>
            <div class="stat-card"><span class="muted">event.code</span><strong>{{ lastKey.code }}</strong></div>
            <div class="stat-card"><span class="muted">keyCode</span><strong>{{ lastKey.keyCode }}</strong></div>
          </div>
        </template>
        <span v-else class="muted">按下键盘任意按键即可查看 Keycode 信息</span>
      </div>
    </template>

    <!-- Wi-Fi 二维码 -->
    <template v-else-if="props.tool === 'media-wifi-qr'">
      <div class="kit-head"><h3>Wi-Fi 二维码生成器</h3></div>
      <div class="wifi-grid">
        <div class="sub-box">
          <span class="muted">Wi-Fi 名称 (SSID)</span>
          <NInput v-model:value="wifiSsid" size="small" />
          <span class="muted">密码</span>
          <NInput v-model:value="wifiPass" size="small" type="password" show-password-on="click" />
          <span class="muted">加密方式</span>
          <NRadioGroup v-model:value="wifiEnc" size="small">
            <NRadioButton value="WPA">WPA/WPA2</NRadioButton>
            <NRadioButton value="WEP">WEP</NRadioButton>
            <NRadioButton value="nopass">无密码</NRadioButton>
          </NRadioGroup>
          <NCheckbox v-model:checked="wifiHidden">隐藏网络</NCheckbox>
        </div>
        <div class="qr-stage">
          <img v-if="wifiQrDataUrl" :src="wifiQrDataUrl" alt="Wi-Fi QR" class="qr-img" />
          <span class="muted">手机扫码即可直接连接该 Wi-Fi</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.kit-wrap { height: 100%; padding: 18px 22px 24px; display: flex; flex-direction: column; gap: 12px; color: var(--xb-text); }
.kit-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.kit-head h3 { margin: 0; font-size: 16px; font-weight: 600; }
.kit-actions, .row-gap { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.row-between { display: flex; align-items: center; justify-content: space-between; }
.col-box { display: flex; flex-direction: column; gap: 6px; }
.split-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.mono-area :deep(textarea) { font-family: 'Cascadia Code', 'JetBrains Mono', Consolas, monospace; font-size: 12px; }
.err-tip { margin: 0; color: #ef4444; font-size: 12px; }
.muted { color: var(--xb-text-muted); font-size: 12px; }
.sub-box { padding: 12px 14px; border-radius: 9px; background: var(--xb-surface); border: 1px solid var(--xb-border); display: flex; flex-direction: column; gap: 8px; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
.stat-card { padding: 12px 14px; border-radius: 8px; background: var(--xb-surface); border: 1px solid var(--xb-border); display: flex; flex-direction: column; gap: 4px; }
.stat-card strong { font-size: 18px; font-family: ui-monospace, Consolas, monospace; }
.clickable { cursor: pointer; }
.kv-row { display: flex; align-items: center; gap: 12px; font-size: 12px; padding: 5px 0; border-bottom: 1px solid var(--xb-border-soft); }
.kv-row:last-child { border-bottom: none; }
.kv-k { width: 110px; flex-shrink: 0; color: var(--xb-text-secondary); }
.kv-v { flex: 1; word-break: break-all; }
.file-drop { display: flex; align-items: center; justify-content: center; height: 88px; border: 1.5px dashed var(--xb-border); border-radius: 10px; background: var(--xb-surface); color: var(--xb-text-secondary); cursor: pointer; font-size: 13px; }
.md-preview { padding: 14px 16px; border-radius: 8px; background: var(--xb-surface); border: 1px solid var(--xb-border); font-size: 13px; line-height: 1.7; overflow: auto; }
.md-preview :deep(pre) { padding: 10px; border-radius: 6px; background: var(--xb-surface-inset); overflow-x: auto; }
.keycode-stage { flex: 1; min-height: 260px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; border-radius: 10px; background: var(--xb-surface); border: 1px solid var(--xb-border); padding: 24px; }
.big-key { font-size: 42px; font-weight: 700; padding: 14px 30px; border-radius: 12px; background: var(--xb-primary-soft); color: var(--xb-primary); font-family: ui-monospace, Consolas, monospace; }
.wifi-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; }
.qr-stage { padding: 20px; border-radius: 10px; background: var(--xb-surface); border: 1px solid var(--xb-border); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.qr-img { width: 220px; height: 220px; border-radius: 8px; background: #fff; padding: 6px; }
@container (max-width: 650px) {
  .direction { display: inline-block; transform: rotate(90deg); }
}
</style>
