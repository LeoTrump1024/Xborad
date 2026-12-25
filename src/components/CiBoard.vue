<script setup lang="ts">
import { healthUrl } from '@/utils/deployGuard'
import { computed, onMounted, ref, watch } from 'vue'
import { NButton, NCheckbox, NInput, NModal, NSelect, useMessage } from 'naive-ui'
import { ciCancel, ciFeishuNotify, ciWebhookStatus, ftpExec } from '@/api'
import { ciKindDefaults, useCiStore, type CiJob, type CiKind } from '@/stores/ciJobs'
import { ciRunningId, ensureCiAuto, pushCiWebhook, readCiWebhook, saveCiWebhook, startCiJob } from '@/utils/ciAuto'
import type { RemoteSite } from '@/utils/remoteSites'

const props = defineProps<{
  profileId: string
  sessionId: string
  connected: boolean
  sites: RemoteSite[]
  bt: boolean
}>()

const message = useMessage()
const store = useCiStore()
const jobs = computed(() => store.listByProfile(props.profileId))
const showForm = ref(false)
const editingId = ref('')
const logOpen = ref(false)
const logName = ref('')
const logText = ref('')
const logJobId = ref('')
const form = ref(emptyForm('java'))
const savedHook = readCiWebhook()
const hook = ref({ enabled: savedHook.enabled, port: String(savedHook.port), secret: savedHook.secret, feishuUrl: savedHook.feishuUrl })
const hookUrl = ref('')
const hookMessage = ref('')
const hookBusy = ref(false)
const remoteDirs = ref<string[]>([])
const loadingDirs = ref(false)

const kinds = [
  { label: 'Java', value: 'java' },
  { label: 'Vue', value: 'vue' },
  { label: 'Node', value: 'node' },
  { label: 'Go', value: 'go' },
  { label: '自定义', value: 'custom' },
]

watch(
  () => hook.value.feishuUrl,
  (url) => {
    const cur = readCiWebhook()
    const next = url.trim()
    if (cur.feishuUrl === next) return
    saveCiWebhook({ ...cur, feishuUrl: next })
  },
)

watch(
  () => store.jobs.find((item) => item.id === logJobId.value)?.lastLog,
  (value) => {
    if (logOpen.value) logText.value = value || ''
  },
)

function emptyForm(kind: CiKind) {
  const defs = ciKindDefaults(kind)
  return {
    name: '',
    kind,
    gitUrl: '',
    branch: 'main',
    gitUser: '',
    gitToken: '',
    buildCmd: defs.buildCmd,
    artifact: defs.artifact,
    remotePath: '',
    port: defs.port,
    deployScript: defs.deployScript,
    healthCheckUrl: '',
    rollbackScript: '',
    autoDeploy: true,
    webhook: false,
  }
}

function onKind(kind: string | number | null) {
  const next = (kind === 'vue' || kind === 'node' || kind === 'go' || kind === 'custom' ? kind : 'java') as CiKind
  const defs = ciKindDefaults(next)
  form.value.kind = next
  if (!editingId.value) {
    form.value.buildCmd = defs.buildCmd
    form.value.artifact = defs.artifact
    form.value.port = defs.port
    form.value.deployScript = defs.deployScript
  }
}

const dirOptions = computed(() => {
  const set = new Set<string>()
  for (const site of props.sites) {
    const path = site.path.replace(/\/+$/, '')
    if (path.startsWith('/www/wwwroot/')) set.add(path)
  }
  for (const dir of remoteDirs.value) set.add(dir.replace(/\/+$/, ''))
  const current = form.value.remotePath.trim().replace(/\/+$/, '')
  if (current) set.add(current)
  return [...set].sort().map((path) => ({ label: path, value: path }))
})

function openAdd() {
  editingId.value = ''
  form.value = emptyForm('vue')
  showForm.value = true
  void loadDirs()
}

function openEdit(job: CiJob) {
  editingId.value = job.id
  form.value = {
    name: job.name,
    kind: job.kind,
    gitUrl: job.gitUrl,
    branch: job.branch,
    gitUser: job.gitUser,
    gitToken: job.gitToken,
    buildCmd: job.buildCmd,
    artifact: job.artifact,
    remotePath: job.remotePath,
    port: job.port,
    deployScript: job.deployScript,
    healthCheckUrl: job.healthCheckUrl || '',
    rollbackScript: job.rollbackScript || '',
    autoDeploy: job.autoDeploy,
    webhook: job.webhook,
  }
  showForm.value = true
  void loadDirs()
}

async function loadDirs() {
  if (!props.sessionId) return
  loadingDirs.value = true
  try {
    const out = await ftpExec(
      props.sessionId,
      "find /www/wwwroot -mindepth 1 -maxdepth 3 -type d ! -name '.*' 2>/dev/null | head -n 400",
      20,
    )
    remoteDirs.value = out
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('/www/wwwroot/'))
  } catch (e) {
    message.error(String(e))
  } finally {
    loadingDirs.value = false
  }
}

function onPickDir(path: string | number | null) {
  const value = path == null ? '' : String(path).trim()
  form.value.remotePath = value
  if (!form.value.name.trim()) {
    const seg = value.split('/').filter(Boolean).pop() || ''
    if (seg && seg !== 'wwwroot') form.value.name = seg
  }
}

function saveForm() {
  try { healthUrl(form.value.healthCheckUrl) } catch {
    message.warning('请输入有效的 HTTP(S) 健康检查地址')
    return
  }
  const name = form.value.name.trim()
  if (!name) {
    message.warning('请填写项目名称')
    return
  }
  if (!form.value.gitUrl.trim()) {
    message.warning('请填写 Git 地址')
    return
  }
  const remotePath = form.value.remotePath.trim().replace(/\/+$/, '') || `/www/wwwroot/${name}`
  if (remotePath === '/www' || remotePath === '/www/wwwroot') {
    message.warning('请选到 /www/wwwroot 下面的具体目录，例如 /www/wwwroot/example.com/admin')
    return
  }
  const patch = {
    ...form.value,
    name,
    profileId: props.profileId,
    remotePath,
  }
  if (editingId.value) store.update(editingId.value, patch)
  else store.add(patch)
  showForm.value = false
}

async function run(job: CiJob) {
  if (job.autoDeploy && !props.sessionId) {
    message.warning('还没有连接服务器，这次只在本机构建')
  }
  logJobId.value = job.id
  logName.value = job.name
  logText.value = ''
  logOpen.value = true
  const result = await startCiJob(job)
  logText.value = store.jobs.find((item) => item.id === job.id)?.lastLog || ''
  if (result === 'queued') message.info('已有任务在构建，这次已排队')
  else if (result !== 'started') message.error(result)
}

async function applyHook() {
  hookBusy.value = true
  try {
    const status = await pushCiWebhook({
      enabled: hook.value.enabled,
      port: Number(hook.value.port) || 8787,
      secret: hook.value.secret.trim(),
      feishuUrl: hook.value.feishuUrl.trim(),
    })
    hookUrl.value = status.url
    hookMessage.value = status.lastMessage || (status.running ? '正在等待推送' : 'Webhook 已关闭')
    if (hook.value.enabled) message.success('Webhook 已开始监听')
  } catch (e) {
    hookMessage.value = String(e)
    message.error(String(e))
  } finally {
    hookBusy.value = false
  }
}

async function testFeishu() {
  const url = hook.value.feishuUrl.trim()
  if (!url.startsWith('https://')) {
    message.warning('请填写 https 开头的飞书机器人地址')
    return
  }
  hookBusy.value = true
  try {
    const cur = readCiWebhook()
    saveCiWebhook({ ...cur, feishuUrl: url })
    await ciFeishuNotify({
      url,
      title: '构建通知已接通',
      template: 'green',
      text: '**说明**\n任务提交、推送钩子、打包、部署，以及任一步失败，都会发到这个群。',
    })
    message.success('测试通知已发到飞书')
  } catch (e) {
    message.error(String(e))
  } finally {
    hookBusy.value = false
  }
}

async function copyHook() {
  if (!hookUrl.value) return
  await navigator.clipboard.writeText(hookUrl.value)
  message.success('已复制 Webhook 地址')
}

function openLog(job: CiJob) {
  logJobId.value = job.id
  logName.value = job.name
  logText.value = job.lastLog || '还没有日志'
  logOpen.value = true
}

function statusText(status: CiJob['lastStatus']) {
  if (status === 'running') return '构建中'
  if (status === 'success') return '成功'
  if (status === 'fail') return '失败'
  return '未构建'
}

onMounted(async () => {
  ensureCiAuto()
  try {
    const status = await ciWebhookStatus()
    hookUrl.value = status.url
    hookMessage.value = status.lastMessage
    if (status.running) hook.value.enabled = true
  } catch {
    /* 旧版本还没有这条命令时，保存后再启动 */
  }
})
</script>

<template>
  <div class="ci">
    <div class="toolbar">
      <NButton size="small" type="primary" @click="openAdd">新建任务</NButton>
      <span class="meta">在这台电脑拉取仓库、执行打包，再把产物上传到当前服务器的站点目录并执行部署脚本。站点列表仍在左边那些项目类型里。本机需要已安装 git，以及对应的 mvn、npm 或 go。</span>
    </div>
    <div class="hook">
      <div class="hook-line">
        <NCheckbox v-model:checked="hook.enabled">GitHub / Gitee 推送后自动构建</NCheckbox>
        <NInput v-model:value="hook.port" placeholder="8787" style="width: 96px" />
        <NInput v-model:value="hook.secret" type="password" show-password-on="click" placeholder="Webhook 密钥" style="width: 220px" />
        <NButton size="small" type="primary" :loading="hookBusy" @click="applyHook">{{ hook.enabled ? '开始监听' : '保存并关闭' }}</NButton>
      </div>
      <p class="hint">
        地址 {{ hookUrl || `http://127.0.0.1:${hook.port || 8787}/hooks/git` }}
        <button v-if="hookUrl" type="button" class="link" @click="copyHook">复制</button>
      </p>
      <div class="hook-line">
        <NInput v-model:value="hook.feishuUrl" placeholder="飞书机器人 Webhook，https://open.feishu.cn/open-apis/bot/v2/hook/..." style="flex: 1; min-width: 280px" />
        <NButton size="small" :loading="hookBusy" @click="testFeishu">测试通知</NButton>
      </div>
      <p class="hint">填写后，任务提交、推送钩子、打包、部署都会发飞书卡片。某一步失败会用红色卡片单独提醒。改完地址后点一次「开始监听」，钩子校验失败也能发到群里。</p>
      <p class="hint">GitHub 选 application/json，Secret 填上面的密钥。Gitee 密码填同一串，勾选 Push。仓库要能访问到这台电脑，可以用内网穿透把这个地址转出去。程序开着、左侧服务器连着，并且任务勾了「推送到该分支时自动构建」，才会部署。</p>
      <p v-if="hookMessage" class="hint">{{ hookMessage }}</p>
    </div>
    <div class="table">
      <div class="head">
        <span>项目</span>
        <span>类型</span>
        <span>分支</span>
        <span>产物</span>
        <span>最近</span>
        <span>操作</span>
      </div>
      <div v-if="!jobs.length" class="empty">还没有构建任务。私有仓库可以填用户名和令牌。</div>
      <div v-for="job in jobs" :key="job.id" class="row">
        <span>
          <strong>{{ job.name }}</strong>
          <small>{{ job.gitUrl }}{{ job.webhook ? ' · 推送自动部署' : '' }}</small>
        </span>
        <span>{{ job.kind }}</span>
        <span>{{ job.branch || 'main' }}</span>
        <span class="clip" :title="job.artifact">{{ job.artifact || '不上传' }}</span>
        <span :class="job.lastStatus">{{ statusText(job.lastStatus) }}</span>
        <span class="ops">
          <button type="button" :disabled="ciRunningId === job.id" @click="run(job)">构建</button>
          <button type="button" @click="openLog(job)">日志</button>
          <button type="button" @click="openEdit(job)">编辑</button>
          <button v-if="ciRunningId === job.id" type="button" @click="ciCancel(job.id)">停止</button>
          <button type="button" class="danger" @click="store.remove(job.id)">删除</button>
        </span>
      </div>
    </div>

    <NModal v-model:show="showForm" preset="card" :title="editingId ? '编辑构建任务' : '新建构建任务'" style="width: 720px">
      <div class="form">
        <div class="grid">
          <div>
            <label>项目名称</label>
            <NInput v-model:value="form.name" placeholder="demo-web" />
          </div>
          <div>
            <label>类型</label>
            <NSelect v-model:value="form.kind" :options="kinds" @update:value="onKind" />
          </div>
        </div>
        <label>Git 地址</label>
        <NInput v-model:value="form.gitUrl" placeholder="https://gitee.com/example/demo-deploy.git" />
        <div class="grid">
          <div>
            <label>分支</label>
            <NInput v-model:value="form.branch" placeholder="main" />
          </div>
          <div>
            <label>用户名（私有仓库）</label>
            <NInput v-model:value="form.gitUser" placeholder="可空" />
          </div>
          <div>
            <label>令牌或密码</label>
            <NInput v-model:value="form.gitToken" type="password" show-password-on="click" placeholder="可空，只存在本机" />
          </div>
        </div>
        <label>本机构建命令</label>
        <NInput v-model:value="form.buildCmd" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="mvn -q -DskipTests package" />
        <label>产物路径</label>
        <NInput v-model:value="form.artifact" placeholder="Vue 填 dist，Java 填 target/*.jar" />
        <label>部署目录</label>
        <div class="dir-row">
          <NSelect
            v-model:value="form.remotePath"
            filterable
            tag
            :options="dirOptions"
            :loading="loadingDirs"
            placeholder="选择 /www/wwwroot 下的目录，例如 /www/wwwroot/example.com/admin"
            @update:value="onPickDir"
          />
          <NButton size="small" :loading="loadingDirs" @click="loadDirs">读取目录</NButton>
        </div>
        <p class="hint">{{ props.bt ? '这台机器检测到宝塔。' : '' }}网站文件在 /www/wwwroot 下面，选到具体文件夹。静态页面会直接铺进这个目录，例如 index.html 就在 /www/wwwroot/example.com/admin，并改成 www 用户。</p>
        <label>端口</label>
        <NInput v-model:value="form.port" placeholder="静态站点可留空，Java 填 8080" />
        <label>部署后在服务器执行</label>
        <NInput v-model:value="form.deployScript" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" />
        <label>健康检查</label>
        <NInput v-model:value="form.healthCheckUrl" placeholder="可选，服务器可访问的 HTTP(S) 地址，返回 2xx 为成功" />
        <label>回滚脚本</label>
        <NInput v-model:value="form.rollbackScript" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }"
          placeholder="可选，部署脚本或检查失败后执行。请在部署前保留上一版本。" />
        <NCheckbox v-model:checked="form.autoDeploy">构建成功后上传并执行脚本</NCheckbox>
        <NCheckbox v-model:checked="form.webhook">推送到该分支时自动构建</NCheckbox>
        <p class="hint">静态目录会按产物文件夹铺平。Java 会找 /www/server/java 里的 JDK，用 www 用户按「-Xmx -Xms -jar」启动。要加 -D 系统属性，写在脚本里 exec 那一行、-jar 前面，引号保持原样。</p>
      </div>
      <template #footer>
        <div class="modal-actions">
          <NButton @click="showForm = false">取消</NButton>
          <NButton type="primary" @click="saveForm">保存</NButton>
        </div>
      </template>
    </NModal>

    <NModal v-model:show="logOpen" preset="card" :title="`${logName} 构建日志`" style="width: 760px">
      <pre class="log">{{ logText || '等待输出…' }}</pre>
    </NModal>
  </div>
</template>

<style scoped>
.ci {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px 16px 12px;
  overflow: auto;
}
.toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.hook { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; padding: 10px 12px; border: 1px solid var(--xb-border); border-radius: 8px; }
.hook-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.link { border: none; background: transparent; color: var(--xb-primary); cursor: pointer; padding: 0 0 0 8px; }
.meta, .hint { color: var(--xb-text-secondary); font-size: 12px; }
.hint { margin: 0; }
.table { border: 1px solid var(--xb-border); border-radius: 8px; overflow: hidden; }
.head, .row {
  display: grid;
  grid-template-columns: minmax(180px, 1.6fr) 72px 80px minmax(100px, 0.8fr) 72px 210px;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
}
.head { background: var(--xb-surface); color: var(--xb-text-secondary); font-size: 12px; }
.row { border-top: 1px solid var(--xb-border); font-size: 13px; }
.row strong, .row small { display: block; }
.row small { color: var(--xb-text-secondary); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.success { color: #18a058; }
.fail { color: #d03050; }
.running { color: var(--xb-primary); }
.ops { display: flex; gap: 8px; flex-wrap: wrap; }
.ops button { border: none; background: transparent; color: var(--xb-primary); cursor: pointer; padding: 0; }
.ops button.danger { color: #d03050; }
.ops button:disabled { opacity: 0.5; cursor: default; }
.empty { padding: 28px 12px; color: var(--xb-text-secondary); }
.form { display: flex; flex-direction: column; gap: 8px; }
.form label { font-size: 12px; color: var(--xb-text-secondary); }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.dir-row { display: flex; gap: 8px; align-items: center; }
.dir-row :deep(.n-select) { flex: 1; }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.log {
  margin: 0;
  max-height: 460px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.5;
  background: #111;
  color: #d6d6d6;
  padding: 12px;
  border-radius: 8px;
}
</style>
