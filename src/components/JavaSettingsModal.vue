<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { NButton, NCheckbox, NIcon, NInput, NModal, NSelect, NSwitch } from 'naive-ui'
import { ContractOutline, ExpandOutline, FolderOutline, SearchOutline } from '@vicons/ionicons5'
import { buildJavaCommand, type RemoteSite } from '@/utils/remoteSites'
import type { JavaForm, JavaMeta } from '@/utils/javaProject'
import SiteAutoReleasePane from '@/components/SiteAutoReleasePane.vue'
import SiteReleaseLogsPane from '@/components/SiteReleaseLogsPane.vue'
import RemotePathPickerModal from '@/components/RemotePathPickerModal.vue'
import RemoteJdkField from '@/components/RemoteJdkField.vue'

const props = defineProps<{
  show: boolean
  site: RemoteSite | null
  meta: JavaMeta | null
  loading: boolean
  saving: boolean
  profileId?: string
  sessionId?: string
  bt?: boolean
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  save: [form: JavaForm]
  control: [action: 'start' | 'stop' | 'restart']
  issueSsl: [domain: string, webroot: string]
  refresh: [logHint?: string]
}>()

const tab = ref('info')
const jar = ref('')
const name = ref('')
const port = ref('')
const jdk = ref('/www/server/java/jdk-17.0.8/bin/java')
const jvmOpts = ref('-Xmx1024M -Xms256M')
const startCmd = ref('')
const runUser = ref('www')
const jmx = ref(false)
const boot = ref(false)
const openPort = ref(false)
const debug = ref(false)
const split = ref(false)
const remark = ref('')
const domains = ref<string[]>([])
const newDomain = ref('')
const mapEnabled = ref(false)
const mapTarget = ref('')
const logDir = ref('/www/wwwlogs/java/springboot')
const liveLog = ref(false)
const logSearch = ref('')
const logOnlyMatches = ref(false)
const logFullscreen = ref(false)
const showJarPicker = ref(false)
const releasePaneRef = ref<{ save: (silent?: boolean) => Promise<unknown> } | null>(null)
let liveTimer: number | null = null

function escapeHtml(raw: string) {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const logStats = computed(() => {
  const raw = props.meta?.log || ''
  const q = logSearch.value.trim()
  if (!raw || !q) return { count: 0, lines: 0 }
  const lowerQ = q.toLowerCase()
  let count = 0
  let lines = 0
  for (const line of raw.split('\n')) {
    const lower = line.toLowerCase()
    let idx = lower.indexOf(lowerQ)
    if (idx >= 0) {
      lines += 1
      while (idx >= 0) {
        count += 1
        idx = lower.indexOf(lowerQ, idx + lowerQ.length)
      }
    }
  }
  return { count, lines }
})

const renderedLogHtml = computed(() => {
  const raw = props.meta?.log || '暂无日志'
  const q = logSearch.value.trim()
  if (!q) return escapeHtml(raw)
  const lowerQ = q.toLowerCase()
  const sourceLines = logOnlyMatches.value
    ? raw.split('\n').filter((line) => line.toLowerCase().includes(lowerQ))
    : raw.split('\n')
  if (!sourceLines.length) return escapeHtml(`没有匹配「${q}」的日志行`)
  const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(${escapedQ})`, 'gi')
  return sourceLines
    .map((line) =>
      line
        .split(re)
        .map((part, idx) =>
          idx % 2 === 1 ? `<mark class="log-mark">${escapeHtml(part)}</mark>` : escapeHtml(part),
        )
        .join(''),
    )
    .join('\n')
})

const tabs = [
  { id: 'info', label: '项目信息' },
  { id: 'domain', label: '域名管理' },
  { id: 'map', label: '外网映射' },
  { id: 'ssl', label: 'SSL' },
  { id: 'status', label: '服务状态' },
  { id: 'logs', label: '项目日志' },
  { id: 'release', label: '自动发版' },
  { id: 'release-logs', label: '发版日志' },
]

watch(
  () => props.show,
  (open) => {
    if (open) {
      tab.value = 'info'
      liveLog.value = false
      logSearch.value = ''
      logOnlyMatches.value = false
      logFullscreen.value = false
    } else {
      logFullscreen.value = false
      stopLive()
    }
  },
)

watch(
  () => props.meta,
  (meta) => {
    if (!props.show || !meta) return
    jar.value = meta.jar
    name.value = meta.name
    port.value = meta.port
    jdk.value = meta.jdk
    jvmOpts.value = jvmFromCmd(meta.startCmd, meta.jdk)
    startCmd.value = meta.startCmd
    runUser.value = meta.runUser
    jmx.value = meta.jmx
    boot.value = meta.boot
    openPort.value = meta.openPort
    debug.value = meta.debug
    split.value = meta.split
    remark.value = meta.remark
    domains.value = [...meta.domains]
    mapEnabled.value = meta.mapEnabled
    mapTarget.value = meta.mapTarget
    logDir.value = meta.logDir || '/www/wwwlogs/java/springboot'
  },
)

function stopLive() {
  if (liveTimer != null) {
    window.clearInterval(liveTimer)
    liveTimer = null
  }
}

onUnmounted(stopLive)

function toggleLive() {
  liveLog.value = !liveLog.value
  stopLive()
  if (liveLog.value) {
    emit('refresh', logDir.value)
    liveTimer = window.setInterval(() => emit('refresh', logDir.value), 2500)
  }
}

function jvmFromCmd(cmd: string, javaBin: string) {
  const mark = cmd.lastIndexOf(' -jar ')
  if (mark < 0) return '-Xmx1024M -Xms256M'
  let head = cmd.slice(0, mark).trim()
  if (javaBin && head.startsWith(javaBin)) head = head.slice(javaBin.length).trim()
  else head = head.replace(/^\S+\s*/, '')
  head = head
    .replace(/-Dcom\.sun\.management\.jmxremote(?:\.\S+)?/g, '')
    .replace(/-agentlib:jdwp=\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return head || '-Xmx1024M -Xms256M'
}

function syncCmd() {
  const jarPath = jar.value.trim()
  const p = port.value.trim()
  startCmd.value = jarPath
    ? buildJavaCommand({ jdk: jdk.value, jar: jarPath, jvmOpts: jvmOpts.value, jmx: jmx.value, debug: debug.value })
    : ''
  if (!mapTarget.value || /127\.0\.0\.1:\d+/.test(mapTarget.value)) {
    mapTarget.value = `http://127.0.0.1:${p || '8080'}`
  }
}

function addDomain() {
  const lines = newDomain.value.split(/[\n,;]+/)
  let added = false
  for (const line of lines) {
    const d = line.trim().replace(/^https?:\/\//, '').split('/')[0]
    if (!d || domains.value.includes(d)) continue
    domains.value = [...domains.value, d]
    added = true
  }
  if (added) newDomain.value = ''
}

function current(): JavaForm {
  return {
    jar: jar.value.trim(),
    name: name.value.trim(),
    port: port.value.trim(),
    jdk: jdk.value.trim(),
    startCmd: startCmd.value.trim(),
    runUser: runUser.value,
    jmx: jmx.value,
    boot: boot.value,
    openPort: openPort.value,
    debug: debug.value,
    split: split.value,
    remark: remark.value.trim(),
    domains: domains.value,
    mapEnabled: mapEnabled.value,
    mapTarget: mapTarget.value.trim() || `http://127.0.0.1:${port.value || '8080'}`,
    logDir: logDir.value.trim() || '/www/wwwlogs/java/springboot',
  }
}

function issue() {
  const domain = domains.value[0] || ''
  if (!domain) return
  const root = jar.value.includes('/') ? jar.value.replace(/\/[^/]+$/, '') : '/www/wwwroot'
  emit('issueSsl', domain, root)
}

function handleFooterSave() {
  if (tab.value === 'release') {
    void releasePaneRef.value?.save(false)
    return
  }
  emit('save', current())
}

function onJarPicked(payload: { path: string; name: string; isDir: boolean }) {
  jar.value = payload.path
  if (!name.value.trim() && payload.name) {
    name.value = payload.name.replace(/\.jar$/i, '')
  }
  syncCmd()
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="site ? `Java项目管理[${site.name}]` : 'Java项目管理'"
    style="width: 920px"
    @update:show="emit('update:show', $event)"
  >
    <div v-if="loading" class="loading">正在读取项目配置…</div>
    <div v-else class="settings">
      <aside class="nav">
        <button v-for="item in tabs" :key="item.id" type="button" :class="{ on: tab === item.id }" @click="tab = item.id">{{ item.label }}</button>
      </aside>
      <section class="pane">
        <template v-if="tab === 'info'">
          <div class="site-row">
            <label>项目类型</label>
            <div class="type-tabs"><span class="on">SpringBoot</span></div>
          </div>
          <div class="site-row">
            <label class="req">项目jar路径</label>
            <NInput v-model:value="jar" @update:value="syncCmd">
              <template #suffix>
                <button
                  type="button"
                  class="path-pick-btn"
                  title="选择或上传项目 Jar 文件"
                  @click="showJarPicker = true"
                >
                  <NIcon size="16"><FolderOutline /></NIcon>
                </button>
              </template>
            </NInput>
          </div>
          <div class="site-row">
            <label class="req">项目名称</label>
            <NInput v-model:value="name" />
          </div>
          <div class="site-row">
            <label class="req">项目端口</label>
            <div class="inline">
              <NInput v-model:value="port" style="flex: 1" @update:value="syncCmd" />
              <NCheckbox v-model:checked="openPort">放行端口</NCheckbox>
            </div>
          </div>
          <div class="site-row">
            <label class="req">项目JDK</label>
            <RemoteJdkField
              v-model="jdk"
              :session-id="sessionId || ''"
              @update:model-value="syncCmd"
            />
          </div>
          <div class="site-row">
            <label>JVM 参数</label>
            <NInput
              v-model:value="jvmOpts"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder='-Xmx1024M -Xms256M -DAPP_CORS_ALLOWED_ORIGIN_PATTERNS="https://example.com,http://localhost:[*]"'
              @update:value="syncCmd"
            />
          </div>
          <div class="site-row">
            <label class="req">项目执行命令</label>
            <div>
              <NInput v-model:value="startCmd" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" />
              <p class="hint">和宝塔一样：JDK、-Xmx/-Xms、-D 在 -jar 前面，www 用户启动。项目端口只用于放行和映射。</p>
            </div>
          </div>
          <div class="site-row">
            <label>jmx监控</label>
            <NCheckbox v-model:checked="jmx" @update:checked="syncCmd">设置jmx后可在性能监控中查询项目性能信息</NCheckbox>
          </div>
          <div class="site-row">
            <label>项目用户</label>
            <div class="inline">
              <NSelect v-model:value="runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
              <span class="hint">无特殊需求请选择 www 用户</span>
            </div>
          </div>
          <div class="site-row">
            <label>开机启动</label>
            <NCheckbox v-model:checked="boot">是否设置开机自动启动（默认自带守护进程每120秒检测一次）</NCheckbox>
          </div>
          <div class="site-row">
            <label>项目备注</label>
            <NInput v-model:value="remark" />
          </div>
          <div class="site-row">
            <label>远程调试开启</label>
            <NCheckbox v-model:checked="debug" @update:checked="syncCmd">设置远程调试，配合 IDEA 使用，生产环境慎用</NCheckbox>
          </div>
          <div class="site-row">
            <label>前后端分离</label>
            <NCheckbox v-model:checked="split">是否设置前后端分离（配合外网映射）</NCheckbox>
          </div>
        </template>
        <template v-else-if="tab === 'domain'">
          <div class="add-bar">
            <NInput v-model:value="newDomain" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="每行一个域名，如 app.example.com" />
            <NButton type="primary" @click="addDomain">添加</NButton>
          </div>
          <div class="table">
            <div class="head"><span>域名</span><span>操作</span></div>
            <div v-if="!domains.length" class="row muted">还没有绑定域名</div>
            <div v-for="d in domains" :key="d" class="row">
              <span class="name">{{ d }}</span>
              <button type="button" class="danger" @click="domains = domains.filter((x) => x !== d)">删除</button>
            </div>
          </div>
        </template>
        <template v-else-if="tab === 'map'">
          <div class="inline">
            <span>开启外网映射</span>
            <NSwitch v-model:value="mapEnabled" />
          </div>
          <label>反代目标</label>
          <NInput v-model:value="mapTarget" placeholder="http://127.0.0.1:8010" :disabled="!mapEnabled" />
          <p class="hint">开启后用绑定域名反向代理到本机 Java 端口，保存时写入 Nginx。</p>
        </template>
        <template v-else-if="tab === 'ssl'">
          <p class="hint">需要先绑定域名。证书申请成功后会部署到 Nginx 并重载。</p>
          <NButton type="primary" :disabled="!domains.length" @click="issue">申请 / 续期证书</NButton>
        </template>
        <template v-else-if="tab === 'status'">
          <div class="status">
            <div>运行状态 <strong :class="meta?.running ? 'ok' : 'warn'">{{ meta?.running ? '运行中' : '已停止' }}</strong></div>
            <div>PID <em>{{ meta?.pid || '-' }}</em></div>
            <div>端口 <em>{{ port || '-' }}</em></div>
            <div class="inline">
              <NButton size="small" @click="emit('control', 'start')">启动</NButton>
              <NButton size="small" @click="emit('control', 'stop')">停止</NButton>
              <NButton size="small" type="primary" @click="emit('control', 'restart')">重启</NButton>
            </div>
          </div>
        </template>
        <template v-else-if="tab === 'logs'">
          <div class="log-path">
            <span>日志路径</span>
            <NInput v-model:value="logDir" placeholder="/www/wwwlogs/java/springboot" />
            <NButton type="primary" size="small" @click="emit('refresh', logDir)">保存</NButton>
          </div>
          <p class="hint">日志大小 {{ meta?.logSize || '-' }}{{ meta?.logFile ? ` · ${meta.logFile}` : '' }}</p>
          <div class="log-toolbar">
            <NButton type="primary" size="small" @click="emit('refresh', logDir)">刷新日志</NButton>
            <NButton size="small" :type="liveLog ? 'primary' : 'default'" @click="toggleLive">实时日志</NButton>
            <NInput
              v-model:value="logSearch"
              size="small"
              clearable
              placeholder="搜索日志关键词…"
              style="flex: 1; min-width: 180px"
            >
              <template #prefix>
                <NIcon><SearchOutline /></NIcon>
              </template>
            </NInput>
            <span v-if="logSearch.trim()" class="match-count">{{ logStats.count }} 处</span>
            <NCheckbox v-if="logSearch.trim()" v-model:checked="logOnlyMatches">仅匹配行</NCheckbox>
            <NButton size="small" title="全屏查看日志" @click="logFullscreen = true">
              <template #icon><NIcon><ExpandOutline /></NIcon></template>
            </NButton>
          </div>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <pre class="log" v-html="renderedLogHtml" />
        </template>
        <template v-else-if="tab === 'release'">
          <SiteAutoReleasePane
            ref="releasePaneRef"
            :profile-id="profileId || ''"
            :session-id="sessionId || ''"
            :site-name="site?.name || name"
            site-kind="java"
            :remote-path="jar || site?.path || ''"
            :port="port"
            :bt="bt"
          />
        </template>
        <template v-else-if="tab === 'release-logs'">
          <SiteReleaseLogsPane
            :profile-id="profileId || ''"
            :session-id="sessionId || ''"
            :site-name="site?.name || name"
            site-kind="java"
            :remote-path="jar || site?.path || ''"
          />
        </template>
      </section>
    </div>
    <template #footer>
      <div class="footer">
        <NButton @click="emit('update:show', false)">取消</NButton>
        <NButton
          v-if="tab !== 'release-logs'"
          type="primary"
          :loading="saving"
          :disabled="loading || (tab !== 'release' && !jar.trim())"
          @click="handleFooterSave"
        >{{ tab === 'release' ? '保存自动发版' : '保存当前配置' }}</NButton>
      </div>
    </template>
    <RemotePathPickerModal
      v-model:show="showJarPicker"
      :session-id="sessionId || ''"
      :initial-path="jar || site?.path || '/www/wwwroot'"
      mode="file"
      :accept-ext="['.jar']"
      title="选择项目 Jar 文件"
      @select="onJarPicked"
    />
    <NModal
      v-model:show="logFullscreen"
      preset="card"
      :title="`项目日志 [${site?.name || name}]${meta?.logFile ? ` · ${meta.logFile}` : ''}`"
      style="width: 96vw; max-width: 1600px"
    >
      <div class="fs-log-wrap">
        <div class="log-toolbar">
          <NButton type="primary" size="small" @click="emit('refresh', logDir)">刷新日志</NButton>
          <NButton size="small" :type="liveLog ? 'primary' : 'default'" @click="toggleLive">实时日志</NButton>
          <NInput
            v-model:value="logSearch"
            size="small"
            clearable
            placeholder="搜索日志关键词…"
            style="flex: 1; max-width: 360px"
          >
            <template #prefix>
              <NIcon><SearchOutline /></NIcon>
            </template>
          </NInput>
          <span v-if="logSearch.trim()" class="match-count">{{ logStats.count }} 处（{{ logStats.lines }} 行）</span>
          <NCheckbox v-if="logSearch.trim()" v-model:checked="logOnlyMatches">仅看匹配行</NCheckbox>
          <div style="flex: 1" />
          <NButton size="small" title="退出全屏" @click="logFullscreen = false">
            <template #icon><NIcon><ContractOutline /></NIcon></template>
            退出全屏
          </NButton>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -->
        <pre class="log fs-log" v-html="renderedLogHtml" />
      </div>
    </NModal>
  </NModal>
</template>

<style scoped>
.settings { display: flex; min-height: 480px; border: 1px solid var(--xb-border); border-radius: 8px; overflow: hidden; }
.nav {
  width: 140px;
  flex-shrink: 0;
  border-right: 1px solid var(--xb-border);
  padding: 8px 0;
  background: var(--xb-bg, #fafafa);
}
.nav button {
  display: block;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  padding: 8px 16px;
  font-size: 13px;
  color: var(--xb-text-secondary);
  cursor: pointer;
}
.nav button.on { color: var(--xb-primary); font-weight: 600; background: var(--xb-primary-soft); }
.pane { flex: 1; padding: 16px 18px; min-width: 0; overflow: auto; }
.site-row { display: grid; grid-template-columns: 108px 1fr; gap: 10px; align-items: start; margin-bottom: 12px; font-size: 13px; }
.site-row > label { padding-top: 6px; color: var(--xb-text-secondary); }
.req::before { content: '*'; color: #d03050; margin-right: 4px; }
.type-tabs .on { display: inline-block; padding: 4px 12px; border-radius: 4px; background: var(--xb-primary); color: #fff; font-size: 12px; }
.inline { display: flex; align-items: center; gap: 12px; }
.hint { margin: 8px 0 0; font-size: 12px; color: var(--xb-text-muted); }
.add-bar { display: flex; gap: 8px; margin-bottom: 12px; align-items: flex-start; }
.table { border: 1px solid var(--xb-border); border-radius: 8px; overflow: hidden; }
.head, .row { display: grid; grid-template-columns: 1fr 60px; gap: 8px; padding: 0 12px; min-height: 38px; align-items: center; font-size: 13px; }
.head { background: var(--xb-surface); color: var(--xb-text-muted); border-bottom: 1px solid var(--xb-border); }
.row { border-bottom: 1px solid var(--xb-border); }
.name { color: var(--xb-primary); }
.danger { border: none; background: transparent; color: #d03050; cursor: pointer; }
.muted { color: var(--xb-text-muted); }
.status { display: flex; flex-direction: column; gap: 12px; font-size: 13px; }
.status em { font-style: normal; color: var(--xb-text-muted); }
.ok { color: #16a34a; }
.warn { color: #d97706; }
.log-path { display: grid; grid-template-columns: 72px 1fr auto; gap: 8px; align-items: center; margin-bottom: 8px; font-size: 13px; }
.log-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.match-count { font-size: 12px; color: var(--xb-primary); white-space: nowrap; }
.log { margin: 12px 0 0; max-height: 380px; overflow: auto; padding: 12px; background: #1e1e1e; color: #d4d4d4; border-radius: 6px; font-size: 12px; line-height: 1.45; white-space: pre-wrap; word-break: break-all; }
.fs-log-wrap { display: flex; flex-direction: column; height: 78vh; }
.fs-log { flex: 1; max-height: none; margin-top: 10px; }
.log :deep(.log-mark) { background: #facc15; color: #111; padding: 0 2px; border-radius: 2px; }
.loading { padding: 48px; text-align: center; color: var(--xb-text-muted); }
.footer { display: flex; justify-content: flex-end; gap: 8px; }
.path-pick-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--xb-text-secondary);
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
}
.path-pick-btn:hover {
  color: var(--xb-primary);
  background: var(--xb-primary-soft);
}
</style>
