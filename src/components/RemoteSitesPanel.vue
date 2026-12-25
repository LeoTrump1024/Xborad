<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import OpsEmpty from '@/components/ftp/OpsEmpty.vue'
import { NButton, NCheckbox, NDropdown, NIcon, NInput, NModal, NPagination, NRadio, NRadioGroup, NSelect, useMessage, type DropdownOption } from 'naive-ui'
import { FolderOutline } from '@vicons/ionicons5'
import {
  buildJavaCommand,
  nginxReloadCommand,
  pm2ListCommand,
  runtimeInfoCommand,
  SITE_KINDS,
  type RemoteSite,
  type SiteKind,
} from '@/utils/remoteSites'
import RemotePathPickerModal from '@/components/RemotePathPickerModal.vue'
import RemoteJdkField from '@/components/RemoteJdkField.vue'
import { useCiStore, type CiJob } from '@/stores/ciJobs'
import { ciRunningId, startCiJob } from '@/utils/ciAuto'
import { kindDefaults, useDeployStore, type DeployProject } from '@/stores/deployProjects'

type SiteRow = {
  key: string
  name: string
  path: string
  site?: RemoteSite
  project?: DeployProject
}

const props = defineProps<{
  profileId: string
  sessionId: string
  sites: RemoteSite[]
  loading: boolean
  connected: boolean
  nginx: boolean
  bt: boolean
  deployingId: string
}>()

const emit = defineEmits<{
  refresh: []
  openPath: [path: string]
  deploy: [project: DeployProject]
  logs: [project: DeployProject]
  exec: [command: string]
  inspect: [command: string, title: string]
  create: [payload: ReturnType<typeof emptyForm> & { profileId: string }]
  removeRow: [row: SiteRow]
  toggle: [site: RemoteSite]
  settings: [site: RemoteSite]
}>()

const message = useMessage()
const store = useDeployStore()
const ciStore = useCiStore()
const kind = ref<SiteKind>('php')
const query = ref('')
const page = ref(1)
const pageSize = ref(10)
const showForm = ref(false)
const editingId = ref('')
const form = ref(emptyForm('php'))
const showStats = ref(false)
const showPathPicker = ref(false)
const pickerMode = ref<'file' | 'dir' | 'any'>('file')
const pickerTarget = ref<'path' | 'execFile'>('path')
const pickerTitle = ref('选择服务器路径')
const pickerExt = ref<string[]>([])
const lastAutoName = ref('')
const lastAutoRemark = ref('')

const kinds = SITE_KINDS
const projects = computed(() => store.listByProfile(props.profileId))

const rows = computed(() => {
  const used = new Set<string>()
  const scanned: SiteRow[] = []
  for (const site of props.sites.filter((s) => s.kind === kind.value)) {
    const project = projects.value.find((p) => p.kind === kind.value && (p.name === site.name || p.path === site.path))
    used.add(site.name)
    if (project) used.add(project.id)
    scanned.push({ key: site.name, name: site.name, path: site.path, site, project })
  }
  const created: SiteRow[] = []
  for (const project of [...projects.value].reverse()) {
    if (project.kind !== kind.value || used.has(project.id) || used.has(project.name)) continue
    created.push({ key: project.id, name: project.name, path: project.path, project })
  }
  const list = [...created, ...scanned]
  const q = query.value.trim().toLowerCase()
  return q
    ? list.filter((row) => `${row.name} ${row.path} ${row.site?.remark || ''} ${row.project?.remark || ''}`.toLowerCase().includes(q))
    : list
})

const paged = computed(() => rows.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const addLabel = computed(() => {
  if (kind.value === 'proxy') return '添加反代'
  if (kind.value === 'php') return '添加站点'
  if (kind.value === 'html') return '添加HTML项目'
  if (kind.value === 'java') return '添加Java项目'
  if (kind.value === 'node') return '添加Node项目'
  if (kind.value === 'go') return '添加Go项目'
  if (kind.value === 'python') return '添加Python项目'
  if (kind.value === 'net') return '添加.Net项目'
  return '添加项目'
})
const formTitle = computed(() => (editingId.value ? '设置' : addLabel.value))
const columns = computed(() => columnsFor(kind.value))
const searchPlaceholder = computed(() =>
  kind.value === 'proxy' || kind.value === 'php' || kind.value === 'html' ? '请输入域名或备注' : '请输入项目名称或备注',
)

const advancedOptions: DropdownOption[] = [
  { label: '重载 Nginx', key: 'nginx' },
  { label: '扫描站点', key: 'scan' },
]

const stats = computed(() => {
  const counts = Object.fromEntries(SITE_KINDS.map((k) => [k.id, 0])) as Record<SiteKind, number>
  for (const site of props.sites) counts[site.kind] = (counts[site.kind] || 0) + 1
  return counts
})

watch([kind, query], () => {
  page.value = 1
})

function emptyForm(k: SiteKind) {
  const defs = kindDefaults(k)
  return {
    name: '',
    kind: k,
    gitUrl: '',
    branch: 'main',
    path: '/www/wwwroot',
    domain: '',
    port: k === 'node' ? '8080' : '',
    proxyTarget: '',
    buildCmd: defs.buildCmd,
    startCmd: k === 'php' || k === 'html' || k === 'proxy' ? defs.startCmd : '',
    remark: '',
    autoDeploy: false,
    phpVersion: '00',
    ftp: 'none',
    database: 'none',
    category: 'default',
    jdk: '/www/server/java/jdk-17.0.8/bin/java',
    jvmOpts: '-Xmx1024M -Xms256M',
    runUser: 'www',
    jmx: false,
    boot: false,
    openPort: false,
    pkg: 'npm',
    nodeVersion: 'system',
    startOpt: 'start',
    pythonEnv: 'python3',
    pyMode: 'cmd',
    envMode: 'none',
    reqPath: '',
    bindDomains: '',
    proxyScheme: 'http',
    proxyHost: '$http_host',
    netVersion: 'system',
    execFile: '',
  }
}

function openAdd() {
  editingId.value = ''
  lastAutoName.value = ''
  lastAutoRemark.value = ''
  form.value = emptyForm(kind.value)
  if (kind.value === 'node') onStartOpt('start')
  showForm.value = true
}

function openPathPicker(
  target: 'path' | 'execFile',
  mode: 'file' | 'dir' | 'any',
  title: string,
  acceptExt: string[] = [],
) {
  pickerTarget.value = target
  pickerMode.value = mode
  pickerTitle.value = title
  pickerExt.value = acceptExt
  showPathPicker.value = true
}

function onPathPicked(payload: { path: string; name: string; isDir: boolean }) {
  if (pickerTarget.value === 'execFile') {
    form.value.execFile = payload.path
    onGoExec()
    const base = payload.name.replace(/\.[^.]+$/, '')
    if (base && (!form.value.name.trim() || form.value.name === lastAutoName.value)) {
      form.value.name = base
      lastAutoName.value = base
    }
    return
  }
  form.value.path = payload.path
  if (form.value.kind === 'java') {
    const file = payload.name || payload.path.split('/').pop() || ''
    const stem = file.replace(/\.jar$/i, '')
    if (stem) {
      if (!form.value.name.trim() || form.value.name === lastAutoName.value) {
        form.value.name = stem
        lastAutoName.value = stem
      }
      if (!form.value.remark.trim() || form.value.remark === lastAutoRemark.value) {
        form.value.remark = stem
        lastAutoRemark.value = stem
      }
    }
    syncJavaCmd()
    return
  }
  if (form.value.kind === 'node' || form.value.kind === 'python' || form.value.kind === 'net' || form.value.kind === 'other') {
    const seg = payload.name || payload.path.split('/').filter(Boolean).pop() || ''
    if (seg && seg !== 'wwwroot' && (!form.value.name.trim() || form.value.name === lastAutoName.value)) {
      form.value.name = seg
      lastAutoName.value = seg
    }
  }
}

function openEdit(row: SiteRow) {
  const p = row.project
  editingId.value = p?.id || ''
  form.value = {
    ...emptyForm(kind.value),
    name: row.name,
    kind: kind.value,
    path: row.path,
    domain: p?.domain || row.site?.name || row.name,
    gitUrl: p?.gitUrl || '',
    branch: p?.branch || 'main',
    port: p?.port || '',
    proxyTarget: p?.proxyTarget || '',
    buildCmd: p?.buildCmd || '',
    startCmd: p?.startCmd || '',
    jdk: p?.startCmd?.match(/^(\S*java)\b/)?.[1] || '/www/server/java/jdk-17.0.8/bin/java',
    jvmOpts: p?.startCmd ? jvmFromStart(p.startCmd) : '-Xmx1024M -Xms256M',
    remark: p?.remark || row.site?.remark || '',
    autoDeploy: p?.autoDeploy || false,
  }
  showForm.value = true
}

const phpVersionOptions = [
  { label: '纯静态', value: '00' },
  { label: 'PHP 82', value: '82' },
  { label: 'PHP 81', value: '81' },
  { label: 'PHP 80', value: '80' },
  { label: 'PHP 74', value: '74' },
]
const noneOptions = [{ label: '不创建', value: 'none' }]
const categoryOptions = [{ label: '默认分类', value: 'default' }]

function firstDomain(raw: string) {
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/:\d+$/, ''))
    .find(Boolean) || ''
}

function onNameInput() {
  if (form.value.kind === 'java') return
  const domain = firstDomain(form.value.name)
  const base = form.value.path.replace(/\/+$/, '')
  if (!base || base === '/www/wwwroot' || base.startsWith('/www/wwwroot/')) {
    form.value.path = domain ? `/www/wwwroot/${domain}` : '/www/wwwroot'
  }
}

function jvmFromStart(cmd: string) {
  const mark = cmd.lastIndexOf(' -jar ')
  if (mark < 0) return '-Xmx1024M -Xms256M'
  const head = cmd.slice(0, mark).trim().replace(/^\S+\s*/, '').replace(/\s+/g, ' ').trim()
  return head || '-Xmx1024M -Xms256M'
}

function syncJavaCmd() {
  const jar = form.value.path.trim()
  if (!jar) {
    form.value.startCmd = ''
    return
  }
  form.value.startCmd = buildJavaCommand({
    jdk: form.value.jdk,
    jar,
    jvmOpts: form.value.jvmOpts,
    jmx: form.value.jmx,
  })
}

function onJarPathInput() {
  const jar = form.value.path.trim()
  const file = jar.split('/').pop() || ''
  if (file.toLowerCase().endsWith('.jar')) {
    const stem = file.replace(/\.jar$/i, '')
    if (!form.value.name.trim()) form.value.name = `${stem}_jar`
    if (!form.value.remark.trim()) form.value.remark = stem
  }
  syncJavaCmd()
}

function parseDomains(raw: string) {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function finishSave(payload: ReturnType<typeof emptyForm> & { profileId: string; domains?: string[] }) {
  if (editingId.value) {
    store.update(editingId.value, payload)
    showForm.value = false
    return
  }
  showForm.value = false
  page.value = 1
  emit('create', payload)
}

function saveForm() {
  const k = form.value.kind
  if (k === 'java') {
    const jar = form.value.path.trim()
    if (!jar) return
    const file = jar.split('/').pop() || 'app.jar'
    const name = form.value.name.trim() || `${file.replace(/\.jar$/i, '')}_jar`
    finishSave({ ...form.value, name, domain: name, path: jar, profileId: props.profileId })
    return
  }
  if (k === 'node' || k === 'go' || k === 'python' || k === 'net') {
    if (!form.value.name.trim()) return
    const exec = form.value.execFile.trim()
    const rawPath = (k === 'go' && exec ? exec : form.value.path).trim()
    if (!rawPath) return
    const dir = k === 'go' && exec.includes('/') ? exec.replace(/\/[^/]+$/, '') : rawPath
    const domains = parseDomains(form.value.bindDomains)
    if (k === 'node' && form.value.startOpt !== 'custom') onStartOpt(form.value.pkg)
    finishSave({
      ...form.value,
      name: form.value.name.trim(),
      domain: domains[0] || form.value.name.trim(),
      domains,
      path: dir,
      startCmd: form.value.startCmd.trim() || (k === 'go' ? exec : form.value.startCmd),
      profileId: props.profileId,
    })
    return
  }
  if (k === 'proxy') {
    const domains = parseDomains(form.value.name)
    if (!domains.length || !form.value.proxyTarget.trim()) return
    finishSave({
      ...form.value,
      name: firstDomain(form.value.name),
      domain: firstDomain(form.value.name),
      domains,
      proxyTarget: form.value.proxyTarget.trim().startsWith('http')
        ? form.value.proxyTarget.trim()
        : `${form.value.proxyScheme}://${form.value.proxyTarget.trim().replace(/^https?:\/\//, '')}`,
      profileId: props.profileId,
    })
    return
  }
  const domains = parseDomains(form.value.name)
  const domain = firstDomain(form.value.name)
  if (!domain) return
  finishSave({
    ...form.value,
    name: domain,
    domain,
    domains,
    path: form.value.path.trim() || `/www/wwwroot/${domain}`,
    profileId: props.profileId,
  })
}

function onStartOpt(_v?: string | number) {
  if (form.value.startOpt === 'custom') return
  const pkg = form.value.pkg
  form.value.startCmd = pkg === 'yarn' ? 'yarn start' : pkg === 'pnpm' ? 'pnpm start' : 'npm start'
}

function onGoExec() {
  form.value.path = form.value.execFile
  if (!form.value.startCmd.trim()) form.value.startCmd = form.value.execFile
}

function onPyMode() {
  if (form.value.pyMode === 'gunicorn') form.value.startCmd = 'gunicorn -w 4 -b 0.0.0.0:8000 app:app'
  else if (form.value.pyMode === 'uwsgi') form.value.startCmd = 'uwsgi --http :8000 --wsgi-file app.py'
  else if (!form.value.startCmd) form.value.startCmd = `${form.value.pythonEnv || 'python3'} app.py`
}

function isAppKind(k: SiteKind) {
  return k === 'java' || k === 'node' || k === 'go' || k === 'python' || k === 'net'
}

function statusText(row: SiteRow) {
  if (row.project && (props.deployingId === row.project.id || row.project.lastStatus === 'running')) return '部署中'
  if (row.site?.status === 'running') return '运行中'
  if (row.site?.status === 'stopped') return isAppKind(kind.value) ? '未启动' : '已停止'
  if (row.project?.lastStatus === 'success') return '运行中'
  if (row.project?.lastStatus === 'fail') return isAppKind(kind.value) ? '未启动' : '已停止'
  return isAppKind(kind.value) ? '未启动' : '未部署'
}

function statusMark(row: SiteRow) {
  return statusText(row) === '运行中' ? '▶' : 'II'
}

function statusClass(row: SiteRow) {
  const t = statusText(row)
  if (t === '运行中') return 'ok'
  if (t === '已停止' || t === '未启动') return 'warn'
  return 'muted'
}

function sslText(row: SiteRow) {
  const raw = row.site?.sslDays || ''
  if (/剩余\d+天/.test(raw)) return raw
  if (raw.includes('已过期')) return '已过期'
  if (raw.includes('未部署')) return '未部署'
  if (row.site?.sslOk) return '已配置'
  if (/\d{2}:\d{2}:\d{2}/.test(raw) || /GMT|notAfter/i.test(raw)) return '已过期'
  return raw || '未部署'
}

function sslClass(row: SiteRow) {
  const t = sslText(row)
  if (t.startsWith('剩余')) return 'ok'
  if (t === '已过期') return 'bad'
  return 'warn'
}

function fmtPhp(value?: string) {
  if (!value || value === '-' || value === '00' || value === '0') return '静态'
  return value
}

function cell(row: SiteRow, col: string) {
  const site = row.site
  const project = row.project
  if (col === 'backup') return site?.backup || '无备份'
  if (col === 'remark') return project?.remark || site?.remark || row.name
  if (col === 'runtime') return fmtPhp(project?.lastRuntime || site?.runtime)
  if (col === 'pid') return site?.pid || project?.lastPid || '--'
  if (col === 'port') return site?.port || project?.port || '--'
  if (col === 'proxy') return project?.proxyTarget || '--'
  if (col === 'ptype') return site?.projectType || (kind.value === 'java' ? 'SpringBoot' : '-')
  return ''
}

function columnsFor(k: SiteKind) {
  if (k === 'php') return ['name', 'status', 'backup', 'path', 'remark', 'runtime', 'ssl', 'ops'] as const
  if (k === 'java') return ['name', 'status', 'ptype', 'port', 'path', 'remark', 'ssl', 'ops'] as const
  if (k === 'node') return ['name', 'status', 'pid', 'path', 'remark', 'runtime', 'ssl', 'ops'] as const
  if (k === 'proxy') return ['name', 'status', 'proxy', 'remark', 'ssl', 'ops'] as const
  return ['name', 'status', 'path', 'remark', 'ssl', 'ops'] as const
}

function colLabel(col: string) {
  const map: Record<string, string> = {
    name: kind.value === 'proxy' ? '域名' : kind.value === 'php' || kind.value === 'html' ? '网站名' : '项目名称',
    status: '状态',
    backup: '备份',
    path: '根目录',
    remark: '备注',
    runtime: kind.value === 'node' ? 'Node版本' : kind.value === 'php' ? 'PHP' : '环境',
    ssl: 'SSL证书',
    ops: '操作',
    pid: 'PID',
    port: '端口',
    proxy: '代理地址',
    ptype: '项目类型',
  }
  return map[col] || col
}

function gridCols(k: SiteKind) {
  if (k === 'php') return 'minmax(140px,1.3fr) 88px 70px minmax(180px,1.6fr) minmax(100px,.9fr) 70px 88px 124px'
  if (k === 'java') return 'minmax(140px,1.2fr) 88px 90px 70px minmax(180px,1.6fr) minmax(100px,.9fr) 88px 124px'
  if (k === 'node') return 'minmax(140px,1.2fr) 88px 80px minmax(180px,1.5fr) minmax(100px,.9fr) 80px 88px 124px'
  if (k === 'proxy') return 'minmax(140px,1.2fr) 88px minmax(180px,1.4fr) minmax(100px,.9fr) 88px 124px'
  return 'minmax(140px,1.2fr) 88px minmax(180px,1.5fr) minmax(100px,.9fr) 88px 124px'
}

function ciJobFor(row: SiteRow): CiJob | undefined {
  return ciStore.findForSite(props.profileId, kind.value, row.name, row.path)
}

function siteFromRow(row: SiteRow): RemoteSite | null {
  if (row.site) return row.site
  if (!row.project) return null
  return {
    name: row.project.name,
    path: row.project.path,
    status: row.project.lastStatus === 'success' ? 'running' : 'stopped',
    backup: '无备份',
    traffic: '查看',
    expire: '永久',
    remark: row.project.remark || row.project.name,
    runtime: row.project.lastRuntime || '',
    sslDays: '未部署',
    sslOk: false,
    kind: row.project.kind,
    projectType: row.project.kind === 'java' ? 'SpringBoot' : '',
    port: row.project.port || '',
    pid: row.project.lastPid || '',
  }
}

function openRowSettings(row: SiteRow) {
  const site = siteFromRow(row)
  if (site) {
    emit('settings', site)
    return
  }
  openEdit(row)
}

function toggleRow(row: SiteRow) {
  const site = siteFromRow(row)
  if (site) emit('toggle', site)
}

async function triggerCiRelease(job: CiJob) {
  const result = await startCiJob(job)
  if (result === 'queued') message.info('已有任务在构建，本次已加入队列')
  else if (result === 'started') message.success(`已开始自动发版：${job.name}`)
  else message.error(result)
}

function onAdvanced(key: string) {
  if (key === 'nginx') emit('exec', nginxReloadCommand())
  if (key === 'scan') emit('refresh')
}

function envTitle() {
  const map: Record<string, string> = {
    php: 'PHP 环境',
    java: 'Java 环境',
    node: 'Node 版本',
    go: 'Go SDK',
    python: 'Python 环境',
    net: '.Net 环境',
  }
  return map[kind.value] || '运行环境'
}
</script>

<template>
  <div class="sites-panel">
    <OpsEmpty v-if="!connected" kind="sites" title="网站部署" description="双击左侧连接，管理站点配置和项目发布" />
    <template v-else>
      <div class="kind-tabs">
        <button
          v-for="item in kinds"
          :key="item.id"
          type="button"
          :class="{ on: kind === item.id }"
          @click="kind = item.id"
        >{{ item.label }}</button>
      </div>
      <div class="sites-toolbar">
        <NButton size="small" type="primary" @click="openAdd">{{ addLabel }}</NButton>
        <NDropdown v-if="kind === 'php' || kind === 'html'" trigger="click" :options="advancedOptions" @select="onAdvanced">
          <NButton size="small">高级设置</NButton>
        </NDropdown>
        <NButton v-if="kind === 'java'" size="small" @click="emit('inspect', runtimeInfoCommand('java'), envTitle())">Java环境管理</NButton>
        <NButton v-if="kind === 'node'" size="small" @click="emit('inspect', runtimeInfoCommand('node'), 'Node版本管理器')">Node版本管理器</NButton>
        <NButton v-if="kind === 'node'" size="small" @click="emit('inspect', pm2ListCommand(), 'PM2监控')">PM2监控</NButton>
        <NButton v-if="kind === 'go'" size="small" @click="emit('inspect', runtimeInfoCommand('go'), 'SDK版本管理')">SDK版本管理</NButton>
        <NButton v-if="kind === 'python'" size="small" @click="emit('inspect', runtimeInfoCommand('python'), 'Python环境管理')">Python环境管理</NButton>
        <NButton v-if="kind === 'net'" size="small" @click="emit('inspect', runtimeInfoCommand('net'), '.Net环境管理')">.Net环境管理</NButton>
        <NButton size="small" @click="showStats = true">网站统计总览</NButton>
        <button v-if="kind === 'php' || kind === 'proxy' || kind === 'html'" type="button" class="chip" @click="emit('exec', nginxReloadCommand())">
          重载 Nginx <em :class="nginx ? 'ok' : 'muted'">▶</em>
        </button>
        <div class="spacer" />
        <NInput v-model:value="query" size="small" clearable :placeholder="searchPlaceholder" style="width: 220px" @update:value="page = 1" />
        <NButton size="small" :loading="loading" @click="emit('refresh')">刷新</NButton>
      </div>
      <div class="sites-table">
        <div class="sites-head" :style="{ gridTemplateColumns: gridCols(kind) }">
          <span v-for="col in columns" :key="col">{{ colLabel(col) }}</span>
        </div>
        <div v-if="loading && !paged.length" class="empty-hint compact">正在读取站点…</div>
        <div v-else-if="!paged.length" class="empty-hint compact">
          您的列表为空，您可以<a @click.prevent="openAdd">{{ addLabel }}</a>
        </div>
        <div v-for="row in paged" :key="row.key" class="sites-row" :style="{ gridTemplateColumns: gridCols(kind) }">
          <template v-for="col in columns" :key="col">
            <span v-if="col === 'name'" class="name-cell">
              <button type="button" class="name" @click="emit('openPath', row.path)">{{ row.name }}</button>
              <span v-if="ciJobFor(row)?.webhook" class="auto-badge" title="已开启自动发版">自动</span>
            </span>
            <button v-else-if="col === 'status'" type="button" :class="statusClass(row)" @click="toggleRow(row)">{{ statusText(row) }} {{ statusMark(row) }}</button>
            <button v-else-if="col === 'path'" type="button" class="path" :title="row.path" @click="emit('openPath', row.path)">{{ row.path }}</button>
            <span v-else-if="col === 'ssl'" :class="sslClass(row)">{{ sslText(row) }}</span>
            <span v-else-if="col === 'ops'" class="ops">
              <button
                v-if="ciJobFor(row)?.gitUrl"
                type="button"
                :disabled="ciRunningId === ciJobFor(row)?.id"
                @click="ciJobFor(row) && triggerCiRelease(ciJobFor(row)!)"
              >{{ ciRunningId === ciJobFor(row)?.id ? '构建中' : '发版' }}</button>
              <button v-else-if="row.project?.gitUrl" type="button" :disabled="deployingId === row.project.id" @click="emit('deploy', row.project)">部署</button>
              <button type="button" @click="openRowSettings(row)">设置</button>
              <button type="button" class="danger" @click="emit('removeRow', row)">删除</button>
            </span>
            <span v-else :class="{ muted: !cell(row, col) || cell(row, col) === '-' || cell(row, col) === '--' }">{{ cell(row, col) }}</span>
          </template>
        </div>
      </div>
      <div class="sites-foot">
        <span>共 {{ rows.length }} 条</span>
        <NPagination
          v-model:page="page"
          v-model:page-size="pageSize"
          :item-count="rows.length"
          :page-sizes="[10, 20, 50]"
          show-size-picker
          size="small"
          @update:page-size="page = 1"
        />
      </div>

    <NModal v-model:show="showForm" preset="card" :title="formTitle" style="width: 720px">
      <div v-if="form.kind === 'java'" class="site-form java-form">
        <div class="site-row">
          <label>项目类型</label>
          <div class="type-tabs">
            <span class="on">SpringBoot</span>
          </div>
        </div>
        <div class="site-row">
          <label class="req">项目jar路径</label>
          <NInput v-model:value="form.path" placeholder="/www/wwwroot" @update:value="onJarPathInput">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择或上传项目 Jar 文件"
                @click="openPathPicker('path', 'file', '选择项目 Jar 文件', ['.jar'])"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label class="req">项目名称</label>
          <NInput v-model:value="form.name" placeholder="选择项目文件, 自动获取名称" />
        </div>
        <div class="site-row">
          <label class="req">项目端口</label>
          <div class="site-inline">
            <NInput v-model:value="form.port" placeholder="8085，只用于放行和反代" style="flex: 1" />
            <NCheckbox v-model:checked="form.openPort">放行端口</NCheckbox>
          </div>
        </div>
        <div class="site-row">
          <label class="req">项目JDK</label>
          <RemoteJdkField
            v-model="form.jdk"
            :session-id="sessionId"
            @update:model-value="syncJavaCmd"
          />
        </div>
        <div class="site-row">
          <label>JVM 参数</label>
          <NInput
            v-model:value="form.jvmOpts"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            placeholder='-Xmx1024M -Xms256M -DAPP_CORS_ALLOWED_ORIGIN_PATTERNS="https://example.com,http://localhost:[*]"'
            @update:value="syncJavaCmd"
          />
        </div>
        <div class="site-row">
          <label class="req">项目执行命令</label>
          <div>
            <NInput v-model:value="form.startCmd" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="/www/server/java/jdk-17.0.8/bin/java -Xmx1024M -Xms256M -jar /www/wwwroot/项目/app.jar" />
            <p class="muted-hint">按宝塔写法：JDK、-Xmx/-Xms、-D 都放在 -jar 前面，用 www 用户启动。端口单独填写，不写进这条命令。</p>
          </div>
        </div>
        <div class="site-row">
          <label>jmx监控</label>
          <NCheckbox v-model:checked="form.jmx" @update:checked="syncJavaCmd">设置jmx后可在性能监控中查询项目性能信息</NCheckbox>
        </div>
        <div class="site-row">
          <label>项目用户</label>
          <div class="site-inline">
            <NSelect v-model:value="form.runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
            <span class="muted-hint">无特殊需求请选择 www 用户</span>
          </div>
        </div>
        <div class="site-row">
          <label>开机启动</label>
          <NCheckbox v-model:checked="form.boot">是否设置开机自动启动</NCheckbox>
        </div>
        <div class="site-row">
          <label>项目备注</label>
          <NInput v-model:value="form.remark" placeholder="输入项目备注，非必填" />
        </div>
      </div>
      <div v-else-if="form.kind === 'php'" class="site-form">
        <div class="site-row">
          <label class="req">域名</label>
          <div class="site-field">
            <NInput
              v-model:value="form.name"
              type="textarea"
              :autosize="{ minRows: 5, maxRows: 8 }"
              placeholder="如需填写多个域名，请换行填写，每行一个域名，默认以80端口&#10;IP地址格式：192.168.1.199&#10;泛解析添加方法 *.domain.com&#10;如另加端口格式为 www.domain.com:88"
              @update:value="onNameInput"
            />
          </div>
        </div>
        <div class="site-row">
          <label>备注</label>
          <NInput v-model:value="form.remark" placeholder="请输入备注,可为空" />
        </div>
        <div class="site-row">
          <label class="req">根目录</label>
          <NInput v-model:value="form.path" placeholder="/www/wwwroot">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择服务器目录"
                @click="openPathPicker('path', 'dir', '选择网站根目录')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label>FTP</label>
          <div class="site-inline">
            <NSelect v-model:value="form.ftp" :options="noneOptions" style="width: 160px" />
            <span class="hint">不创建 FTP</span>
          </div>
        </div>
        <div class="site-row">
          <label>数据库</label>
          <div class="site-inline">
            <NSelect v-model:value="form.database" :options="noneOptions" style="width: 160px" />
            <span class="hint">不创建数据库</span>
          </div>
        </div>
        <div class="site-row">
          <label>PHP版本</label>
          <NSelect v-model:value="form.phpVersion" :options="phpVersionOptions" style="width: 160px" />
        </div>
        <div class="site-row">
          <label>网站分类</label>
          <NSelect v-model:value="form.category" :options="categoryOptions" style="width: 160px" />
        </div>
      </div>
      <div v-else-if="form.kind === 'html'" class="site-form java-form">
        <div class="site-row">
          <label class="req">绑定域名</label>
          <NInput v-model:value="form.name" type="textarea" :autosize="{ minRows: 4, maxRows: 7 }" placeholder="如需填写多个域名，请换行填写，每行一个域名，默认为80端口" />
        </div>
        <div class="site-row">
          <label>备注</label>
          <NInput v-model:value="form.remark" placeholder="请输入备注，可为空" />
        </div>
        <div class="site-row">
          <label class="req">根目录</label>
          <NInput v-model:value="form.path" placeholder="/www/wwwroot">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择服务器目录"
                @click="openPathPicker('path', 'dir', '选择网站根目录')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label>FTP</label>
          <NSelect v-model:value="form.ftp" :options="noneOptions" style="width: 160px" />
        </div>
      </div>
      <div v-else-if="form.kind === 'node'" class="site-form java-form">
        <div class="site-row">
          <label class="req">项目目录</label>
          <NInput v-model:value="form.path" placeholder="/www/wwwroot">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择项目目录"
                @click="openPathPicker('path', 'dir', '选择 Node 项目目录')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label class="req">项目名称</label>
          <NInput v-model:value="form.name" placeholder="请输入node项目名称" />
        </div>
        <div class="site-row">
          <label class="req">启动选项</label>
          <div class="site-inline">
            <NSelect
              v-model:value="form.startOpt"
              :options="[{ label: 'npm start / yarn start', value: 'start' }, { label: '自定义启动命令', value: 'custom' }]"
              style="width: 220px"
              @update:value="onStartOpt"
            />
            <span class="muted-hint">自动获取 package.json 中的启动模式</span>
          </div>
        </div>
        <div v-if="form.startOpt === 'custom'" class="site-row">
          <label>启动命令</label>
          <NInput v-model:value="form.startCmd" placeholder="npm start / node app.js / pm2 start" />
        </div>
        <div class="site-row">
          <label class="req">项目端口</label>
          <div class="site-inline">
            <NInput v-model:value="form.port" placeholder="请输入真实端口" style="flex: 1" />
            <NCheckbox v-model:checked="form.openPort">放行端口</NCheckbox>
          </div>
        </div>
        <div class="site-row">
          <label>运行用户</label>
          <div class="site-inline">
            <NSelect v-model:value="form.runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
            <span class="muted-hint">无特殊需求请选择 www 用户</span>
          </div>
        </div>
        <div class="site-row">
          <label>包管理器</label>
          <div class="site-inline">
            <NSelect v-model:value="form.pkg" :options="[{ label: 'npm', value: 'npm' }, { label: 'yarn', value: 'yarn' }, { label: 'pnpm', value: 'pnpm' }]" style="width: 160px" @update:value="onStartOpt" />
            <span class="muted-hint">请选择项目的包管理器</span>
          </div>
        </div>
        <div class="site-row">
          <label>Node版本</label>
          <div class="site-inline">
            <NSelect v-model:value="form.nodeVersion" :options="[{ label: '系统默认', value: 'system' }]" tag filterable style="width: 160px" />
            <span class="muted-hint">请根据项目选择合适的 Node 版本</span>
          </div>
        </div>
        <div class="site-row">
          <label>项目备注</label>
          <NInput v-model:value="form.remark" placeholder="输入项目备注，非必填" />
        </div>
        <div class="site-row">
          <label>绑定域名</label>
          <NInput v-model:value="form.bindDomains" type="textarea" :autosize="{ minRows: 4, maxRows: 6 }" placeholder="如需填写多个域名，请换行填写，每行一个域名，默认为80端口" />
        </div>
        <ul class="form-tips">
          <li>【启动选项】：默认读取 package.json 中的 scripts，也可选择自定义启动命令</li>
          <li>【项目端口】：错误端口会导致 502，可先随意填写，启动后再改</li>
          <li>【运行用户】：默认 www，root 运行可能带来安全风险</li>
        </ul>
      </div>
      <div v-else-if="form.kind === 'go'" class="site-form java-form">
        <div class="site-row">
          <label class="req">项目执行文件</label>
          <NInput v-model:value="form.execFile" placeholder="请选择项目可执行文件" @update:value="onGoExec">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择或上传可执行文件"
                @click="openPathPicker('execFile', 'file', '选择 Go 项目可执行文件')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label class="req">项目名称</label>
          <NInput v-model:value="form.name" placeholder="请输入GO项目名称" />
        </div>
        <div class="site-row">
          <label class="req">项目端口</label>
          <div class="site-inline">
            <NInput v-model:value="form.port" placeholder="请输入项目的真实端口" style="flex: 1" />
            <NCheckbox v-model:checked="form.openPort">放行端口</NCheckbox>
          </div>
        </div>
        <div class="site-row">
          <label class="req">执行命令</label>
          <NInput v-model:value="form.startCmd" placeholder="请输入项目的执行命令" />
        </div>
        <div class="site-row">
          <label>运行用户</label>
          <div class="site-inline">
            <NSelect v-model:value="form.runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
            <span class="muted-hint">无特殊需求请选择 www 用户</span>
          </div>
        </div>
        <div class="site-row">
          <label>开机启动</label>
          <NCheckbox v-model:checked="form.boot">是否设置开机自动启动</NCheckbox>
        </div>
        <div class="site-row">
          <label>项目备注</label>
          <NInput v-model:value="form.remark" placeholder="输入项目备注，非必填" />
        </div>
        <div class="site-row">
          <label>绑定域名</label>
          <NInput v-model:value="form.bindDomains" type="textarea" :autosize="{ minRows: 4, maxRows: 6 }" placeholder="如需填写多个域名，请换行填写，每行一个域名，默认为80端口" />
        </div>
        <ul class="form-tips">
          <li>执行命令：请输入项目需要携带的参数，默认请输入执行文件名</li>
        </ul>
      </div>
      <div v-else-if="form.kind === 'python'" class="site-form java-form">
        <div class="site-row">
          <label class="req">项目名称</label>
          <NInput v-model:value="form.name" placeholder="请输入Python项目名称" />
        </div>
        <div class="site-row">
          <label class="req">Python环境</label>
          <NSelect v-model:value="form.pythonEnv" :options="[{ label: 'python3', value: 'python3' }, { label: 'python', value: 'python' }]" tag filterable />
        </div>
        <div class="site-row">
          <label>启动方式</label>
          <div class="type-tabs">
            <button type="button" :class="{ on: form.pyMode === 'cmd' }" @click="form.pyMode = 'cmd'; onPyMode()">命令行启动</button>
            <button type="button" :class="{ on: form.pyMode === 'uwsgi' }" @click="form.pyMode = 'uwsgi'; onPyMode()">uwsgi</button>
            <button type="button" :class="{ on: form.pyMode === 'gunicorn' }" @click="form.pyMode = 'gunicorn'; onPyMode()">gunicorn</button>
          </div>
        </div>
        <div class="site-row">
          <label class="req">项目路径</label>
          <NInput v-model:value="form.path" placeholder="项目的根路径">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择项目路径"
                @click="openPathPicker('path', 'dir', '选择 Python 项目路径')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label>启动命令</label>
          <NInput v-model:value="form.startCmd" placeholder="请输入启动命令" />
        </div>
        <div class="site-row">
          <label>环境变量</label>
          <NRadioGroup v-model:value="form.envMode">
            <NRadio value="none">无</NRadio>
            <NRadio value="manual">指定变量</NRadio>
            <NRadio value="file">从文件加载</NRadio>
          </NRadioGroup>
        </div>
        <div class="site-row">
          <label>启动用户</label>
          <NSelect v-model:value="form.runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
        </div>
        <div class="site-row">
          <label>安装依赖包</label>
          <NInput v-model:value="form.reqPath" placeholder="安装依赖包路径（非必填）" />
        </div>
        <ul class="form-tips">
          <li>执行命令：请输入项目需要携带的参数，默认请输入执行文件名</li>
          <li>通讯协议：传统 Flask 为 wsgi，FastAPI 为 asgi</li>
        </ul>
      </div>
      <div v-else-if="form.kind === 'net'" class="site-form java-form">
        <div class="site-row">
          <label class="req">项目名称</label>
          <NInput v-model:value="form.name" placeholder="请输入项目名称" />
        </div>
        <div class="site-row">
          <label class="req">运行路径</label>
          <NInput v-model:value="form.path" placeholder="项目的运行路径">
            <template #suffix>
              <button
                type="button"
                class="path-pick-btn"
                title="选择运行路径"
                @click="openPathPicker('path', 'dir', '选择 .Net 运行路径')"
              >
                <NIcon size="16"><FolderOutline /></NIcon>
              </button>
            </template>
          </NInput>
        </div>
        <div class="site-row">
          <label class="req">启动命令</label>
          <NInput v-model:value="form.startCmd" placeholder="请输入项目的启动命令" />
        </div>
        <div class="site-row">
          <label class="req">项目端口</label>
          <div class="site-inline">
            <NInput v-model:value="form.port" placeholder="项目真实端口" style="flex: 1" />
            <NCheckbox v-model:checked="form.openPort">放行端口</NCheckbox>
          </div>
        </div>
        <div class="site-row">
          <label class="req">Net版本</label>
          <NSelect v-model:value="form.netVersion" :options="[{ label: '系统默认', value: 'system' }]" tag filterable />
        </div>
        <div class="site-row">
          <label>开机启动</label>
          <NCheckbox v-model:checked="form.boot">是否设置开机自动启动</NCheckbox>
        </div>
        <div class="site-row">
          <label>启动用户</label>
          <NSelect v-model:value="form.runUser" :options="[{ label: 'www', value: 'www' }, { label: 'root', value: 'root' }]" style="width: 160px" />
        </div>
        <div class="site-row">
          <label>项目备注</label>
          <NInput v-model:value="form.remark" placeholder="输入项目备注，非必填" />
        </div>
      </div>
      <div v-else-if="form.kind === 'proxy'" class="site-form java-form">
        <div class="site-row">
          <label class="req">域名</label>
          <NInput v-model:value="form.name" type="textarea" :autosize="{ minRows: 4, maxRows: 7 }" placeholder="如需填写多个域名，请换行填写，每行一个域名，默认为80端口" />
        </div>
        <div class="site-row">
          <label class="req">目标</label>
          <div class="site-inline">
            <NSelect v-model:value="form.proxyScheme" :options="[{ label: 'URL地址', value: 'http' }, { label: 'https', value: 'https' }]" style="width: 120px" />
            <NInput v-model:value="form.proxyTarget" placeholder="http://" />
          </div>
        </div>
        <div class="site-row">
          <label class="req">发送域名</label>
          <NInput v-model:value="form.proxyHost" placeholder="$http_host" />
        </div>
        <div class="site-row">
          <label>备注</label>
          <NInput v-model:value="form.remark" placeholder="请输入备注，可为空" />
        </div>
        <ul class="form-tips">
          <li>目标：填写可访问的 URL，例如 http://127.0.0.1:15700</li>
          <li>发送域名：默认 $http_host，将访问域名传到后端</li>
        </ul>
      </div>
      <div v-else class="add-form">
        <label>项目名称</label>
        <NInput v-model:value="form.name" placeholder="项目名" />
        <label>根目录</label>
        <NInput v-model:value="form.path" placeholder="/www/wwwroot" />
        <label>备注</label>
        <NInput v-model:value="form.remark" placeholder="可选" />
      </div>
      <template #footer>
        <div class="modal-actions">
          <NButton @click="showForm = false">取消</NButton>
          <NButton type="primary" :disabled="form.kind === 'java' ? !form.path.trim() : !form.name.trim()" @click="saveForm">确定</NButton>
        </div>
      </template>
    </NModal>

    <RemotePathPickerModal
      v-model:show="showPathPicker"
      :session-id="sessionId"
      :initial-path="pickerTarget === 'execFile' ? form.execFile : form.path"
      :mode="pickerMode"
      :accept-ext="pickerExt"
      :title="pickerTitle"
      @select="onPathPicked"
    />

    <NModal v-model:show="showStats" preset="card" title="网站统计总览" style="width: 420px">
      <div class="stats-list">
        <div v-for="item in kinds" :key="item.id" class="stats-row">
          <span>{{ item.label }}</span>
          <strong>{{ stats[item.id] || 0 }}</strong>
        </div>
        <div class="stats-row"><span>Nginx</span><strong>{{ nginx ? '已安装' : '未检测到' }}</strong></div>
        <div class="stats-row"><span>宝塔面板</span><strong>{{ bt ? '已检测到' : '未检测到' }}</strong></div>
      </div>
    </NModal>
    </template>
  </div>
</template>

<style scoped>
.sites-panel {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px 16px 12px;
  overflow: hidden;
}
.kind-tabs {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
  padding: 3px;
  margin: 4px 0 12px;
  background: var(--xb-surface-inset);
  border-radius: 8px;
  align-self: flex-start;
}
.kind-tabs button {
  border: none;
  background: transparent;
  border-radius: 6px;
  color: var(--xb-text-secondary);
  padding: 6px 11px;
  font-size: 12px;
  cursor: pointer;
}
.kind-tabs button:hover { color: var(--xb-primary); }
.kind-tabs button.on {
  background: var(--xb-surface-raised);
  box-shadow: 0 1px 4px var(--xb-border);
  color: var(--xb-primary);
  font-weight: 600;
}
.sites-row:hover { background: var(--xb-surface-inset); }
.sites-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.spacer { flex: 1; }
.chip {
  border: none;
  background: transparent;
  color: var(--xb-text);
  font-size: 13px;
  cursor: pointer;
  padding: 0 4px;
}
.chip em { font-style: normal; margin-left: 4px; }
.empty-hint {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--xb-text-muted);
  font-size: 13px;
  text-align: center;
  padding: 24px;
}
.empty-hint.compact { min-height: 120px; flex: none; }
.empty-hint a {
  color: var(--xb-primary);
  cursor: pointer;
  margin-left: 4px;
}
.sites-table {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--xb-border);
  border-radius: 8px;
}
.sites-head,
.sites-row {
  display: grid;
  gap: 8px;
  align-items: center;
  padding: 0 10px;
  min-height: 42px;
  font-size: 12px;
}
.sites-head {
  position: sticky;
  top: 0;
  background: var(--xb-surface-inset);
  color: var(--xb-text-secondary);
  font-weight: 600;
  min-height: 35px;
  border-bottom: 1px solid var(--xb-border);
  z-index: 1;
}
.sites-row { border-bottom: 1px solid var(--xb-border); }
.sites-row:hover { background: var(--xb-primary-soft); }
.name, .path {
  border: none;
  background: transparent;
  text-align: left;
  color: var(--xb-primary);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sites-row button {
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
  font-size: 12px;
}
.ok { color: #16a34a; }
.warn { color: #d97706; }
.bad { color: #d03050; }
.muted { color: var(--xb-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ops { display: flex; gap: 8px; }
.ops button { color: var(--xb-primary); }
.ops button.danger { color: #d03050; }
.ops button:disabled { opacity: 0.45; cursor: default; }
.sites-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 8px;
  font-size: 12px;
  color: var(--xb-text-muted);
}
.pager { display: flex; align-items: center; gap: 8px; }
.pager button {
  width: 26px;
  height: 26px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
  border-radius: 6px;
  cursor: pointer;
}
.pager em { font-style: normal; color: var(--xb-text); }
.add-form { display: flex; flex-direction: column; gap: 8px; }
.add-form label { font-size: 12px; color: var(--xb-text-secondary); }
.site-form { display: flex; flex-direction: column; gap: 14px; }
.site-row { display: grid; grid-template-columns: 72px 1fr; gap: 12px; align-items: start; }
.java-form .site-row { grid-template-columns: 108px 1fr; }
.type-tabs { display: flex; gap: 8px; }
.type-tabs span,
.type-tabs button {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border-radius: 4px;
  font-size: 13px;
  border: 1px solid var(--xb-border);
  background: transparent;
  color: var(--xb-text);
  cursor: pointer;
}
.type-tabs span.on,
.type-tabs button.on {
  background: var(--xb-primary);
  color: #fff;
  border-color: transparent;
}
.form-tips {
  margin: 8px 0 0;
  padding-left: 20px;
  color: var(--xb-text-muted);
  font-size: 12px;
  line-height: 1.7;
}
.muted-hint { font-size: 12px; color: var(--xb-text-muted); }
.site-row label {
  padding-top: 6px;
  font-size: 13px;
  color: var(--xb-text-secondary);
  text-align: right;
}
.site-row label.req::before { content: '* '; color: #d03050; }
.site-inline { display: flex; align-items: center; gap: 10px; }
.hint { font-size: 12px; color: #d03050; }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.stats-list { display: flex; flex-direction: column; gap: 8px; }
.stats-row { display: flex; justify-content: space-between; font-size: 13px; }
.name-cell { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.auto-badge {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  color: var(--xb-primary);
  background: var(--xb-primary-soft);
}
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
