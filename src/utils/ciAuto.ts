import { guardedDeploy, healthUrl } from './deployGuard'
import { ref, watch } from 'vue'
import { ciFeishuNotify, ciStart, ciWebhookApply, ftpExec, ftpUpload, listenCiDone, listenCiLog, listenCiWebhook } from '@/api'
import { ciKindDefaults, useCiStore, type CiJob } from '@/stores/ciJobs'
import { useSessionsStore } from '@/stores/sessions'

const HOOK_KEY = 'xb-ci-webhook-v1'
const queue: string[] = []
const pending = new Map<string, CiJob>()
export const ciRunningId = ref('')
let hooked = false

export interface CiWebhookConfig {
  enabled: boolean
  port: number
  secret: string
  feishuUrl: string
  publicUrl?: string
}

export function readCiWebhook(): CiWebhookConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(HOOK_KEY) || '{}') as Partial<CiWebhookConfig>
    return {
      enabled: raw.enabled === true,
      port: Number(raw.port) >= 1024 && Number(raw.port) <= 65535 ? Number(raw.port) : 8787,
      secret: typeof raw.secret === 'string' ? raw.secret : '',
      feishuUrl: typeof raw.feishuUrl === 'string' ? raw.feishuUrl : '',
      publicUrl: typeof raw.publicUrl === 'string' ? raw.publicUrl : '',
    }
  } catch {
    return { enabled: false, port: 8787, secret: '', feishuUrl: '', publicUrl: '' }
  }
}

export function saveCiWebhook(config: CiWebhookConfig) {
  localStorage.setItem(HOOK_KEY, JSON.stringify(config))
}

function sessionId(profileId?: string) {
  const sessions = useSessionsStore()
  if (profileId) {
    const matched = sessions.ftpTabs.find((tab) => tab.profileId === profileId && tab.backendSessionId)
    if (matched?.backendSessionId) return matched.backendSessionId
  }
  return sessions.activeFtpTab()?.backendSessionId || ''
}

function quote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function fillScript(job: CiJob, artifactName = '') {
  const port = (job.port || '8080').replace(/[^\d]/g, '') || '8080'
  const name = job.name.replace(/[^\w.-]/g, '_') || 'app'
  const folder = artifactName || job.artifact.split(/[/\\]/).filter(Boolean).pop() || 'dist'
  return job.deployScript
    .split('{{path}}').join(quote(job.remotePath.trim() || '/tmp'))
    .split('{{port}}').join(quote(port))
    .split('{{name}}').join(quote(name))
    .split('{{artifactName}}').join(quote(folder))
}

function safeText(raw: string) {
  return raw.replace(/https?:\/\/[^/\s:@]+:[^@\s/]+@/g, 'https://***@').trim()
}

function brief(raw: string) {
  const text = safeText(raw).split('\n').slice(-12).join('\n')
  return text.length > 800 ? `${text.slice(0, 800)}…` : text
}

async function tell(
  job: Pick<CiJob, 'id' | 'name' | 'branch' | 'remotePath' | 'feishuUrl'> | null,
  title: string,
  template: 'blue' | 'green' | 'red' | 'orange',
  detail: string,
) {
  const url = (job?.feishuUrl || '').trim() || readCiWebhook().feishuUrl.trim()
  if (!url.startsWith('https://')) return
  const lines = [
    job?.name ? `**项目**\n${job.name}` : '',
    job?.branch ? `**分支**\n${job.branch}` : '',
    job?.remotePath ? `**目录**\n${job.remotePath}` : '',
    `**说明**\n${brief(detail) || '无'}`,
  ].filter(Boolean)
  try {
    await ciFeishuNotify({ url, title, template, text: lines.join('\n') })
  } catch (e) {
    if (job) appendLog(job.id, `[飞书] ${title} 通知失败：${e}`)
  }
}

function appendLog(id: string, line: string) {
  const store = useCiStore()
  const job = store.jobs.find((item) => item.id === id)
  const next = `${job?.lastLog || ''}${job?.lastLog ? '\n' : ''}${line}`.split('\n').slice(-400).join('\n')
  store.update(id, { lastLog: next })
}

async function deployArtifact(job: CiJob, artifact: string) {
  healthUrl(job.healthCheckUrl)
  const sid = sessionId(job.profileId)
  if (!sid) throw new Error('请先在左侧连上这台服务器，再自动部署')
  const path = job.remotePath.trim().replace(/\/+$/, '')
  if (!path || path === '/www' || path === '/www/wwwroot') {
    throw new Error('请选到 /www/wwwroot 下面的具体目录，例如 /www/wwwroot/example.com/admin')
  }
  const folder = artifact.split(/[/\\]/).filter(Boolean).pop() || ''
  appendLog(job.id, `[Deploy] 上传到 ${path}`)
  await ftpExec(sid, `mkdir -p ${quote(path)}`, 30)
  if (job.artifact.trim() && artifact) {
    await ftpUpload(sid, path, [artifact])
    appendLog(job.id, folder ? `[Deploy] 已上传 ${folder}` : '[Deploy] 上传完成')
  }
  const legacyVue = [
    'DIR={{path}}',
    'mkdir -p "$DIR"',
    'if [ -d "$DIR/dist" ]; then cp -a "$DIR/dist/." "$DIR/" && rm -rf "$DIR/dist"; fi',
    'echo deployed',
  ].join('\n')
  const legacyJava = [
    'DIR={{path}}',
    'PORT={{port}}',
    'mkdir -p "$DIR"',
    'cd "$DIR"',
    'NEW=$(ls -t *.jar 2>/dev/null | head -1)',
    'for j in *.jar; do [ -f "$j" ] || continue; [ "$j" = "$NEW" ] && continue; mv "$j" "$j.bak"; done',
    'ls -t *.jar.bak 2>/dev/null | tail -n +4 | while read -r f; do rm -f "$f"; done',
    'setsid nohup java -jar "$NEW" --server.port="$PORT" > app.log 2>&1 < /dev/null &',
    'echo started',
  ].join('\n')
  const legacyJava2 = [
    'DIR={{path}}',
    'mkdir -p "$DIR"',
    'cd "$DIR"',
    'NEW=$(ls -t *.jar 2>/dev/null | head -1)',
    'for j in *.jar; do [ -f "$j" ] || continue; [ "$j" = "$NEW" ] && continue; mv "$j" "$j.bak"; done',
    'ls -t *.jar.bak 2>/dev/null | tail -n +4 | while read -r f; do rm -f "$f"; done',
    '[ -n "$NEW" ] || { echo "no jar"; exit 1; }',
    'JAVA=$(ls -d /www/server/java/jdk-*/bin/java 2>/dev/null | sort -V | tail -1)',
    '[ -x "$JAVA" ] || JAVA=/usr/bin/java',
    'pkill -f "$DIR/$NEW" >/dev/null 2>&1 || true',
    'chown www:www "$DIR/$NEW" 2>/dev/null || true',
    'u=www; id "$u" >/dev/null 2>&1 || u=root',
    'cat > "$DIR/.xb-java.sh" << EOF',
    '#!/bin/bash',
    'cd "$DIR"',
    'exec "$JAVA" -Xmx1024M -Xms256M -jar "$DIR/$NEW"',
    'EOF',
    'chmod 755 "$DIR/.xb-java.sh"',
    'su -s /bin/bash "$u" -c "setsid nohup \\"$DIR/.xb-java.sh\\" >> \\"$DIR/app.log\\" 2>&1 < /dev/null &"',
    'echo started',
  ].join('\n')
  const legacyJava3 = [
    'DIR={{path}}',
    'mkdir -p "$DIR"',
    'cd "$DIR"',
    'NEW=$(ls -t *.jar 2>/dev/null | head -1)',
    'for j in *.jar; do [ -f "$j" ] || continue; [ "$j" = "$NEW" ] && continue; mv "$j" "$j.bak"; done',
    'ls -t *.jar.bak 2>/dev/null | tail -n +4 | while read -r f; do rm -f "$f"; done',
    '[ -n "$NEW" ] || { echo "no jar"; exit 1; }',
    '[ -f /etc/profile ] && . /etc/profile >/dev/null 2>&1 || true',
    'JAVA=$(ls -d /www/server/java/jdk-*/bin/java 2>/dev/null | sort -V | tail -1)',
    '[ -x "$JAVA" ] || JAVA=$(command -v java 2>/dev/null || echo /usr/bin/java)',
    '[ -x "$JAVA" ] || { echo "no java found"; exit 1; }',
    'for P in $(ps -eo pid=,args= | grep -F "$NEW" | grep -i java | grep -v grep | awk \'{print $1}\'); do [ "$P" = "$$" ] || [ "$P" = "$PPID" ] && continue; kill "$P" 2>/dev/null || true; done',
    'u=www; id "$u" >/dev/null 2>&1 || u=root',
    'touch "$DIR/app.log"',
    'chown "$u":"$u" "$DIR/$NEW" "$DIR/app.log" 2>/dev/null || true',
    'chmod a+r "$DIR/$NEW" 2>/dev/null || true',
    'cat > "$DIR/.xb-java.sh" << EOF',
    '#!/bin/bash',
    'cd "$DIR"',
    'exec "$JAVA" -Xmx1024M -Xms256M -jar "$DIR/$NEW"',
    'EOF',
    'chmod 755 "$DIR/.xb-java.sh"',
    'chown "$u":"$u" "$DIR/.xb-java.sh" 2>/dev/null || true',
    'su -s /bin/bash "$u" -c "setsid nohup \\"$DIR/.xb-java.sh\\" >> \\"$DIR/app.log\\" 2>&1 < /dev/null &"',
    'echo started',
  ].join('\n')
  const script = (job.kind === 'vue' && job.deployScript.trim() === legacyVue
    ? ciKindDefaults('vue').deployScript
    : job.kind === 'java' &&
        (job.deployScript.trim() === legacyJava ||
          job.deployScript.trim() === legacyJava2 ||
          job.deployScript.trim() === legacyJava3)
      ? ciKindDefaults('java').deployScript
      : job.deployScript
  ).trim()
  const guarded = guardedDeploy(script, job.healthCheckUrl, job.rollbackScript)
  if (guarded) {
    appendLog(job.id, '[Deploy] 发布到网站目录')
    const body = fillScript({ ...job, remotePath: path, deployScript: guarded }, folder)
    const out = await ftpExec(sid, `bash -lc ${quote(body)}\necho XB_CI_EXIT:$?`, 300)
    const code = out.match(/XB_CI_EXIT:(\d+)\s*$/)?.[1]
    const shown = out.replace(/\n?XB_CI_EXIT:\d+\s*$/, '').trim()
    if (shown) appendLog(job.id, shown)
    if (!code) throw new Error('未收到部署退出码，请核对服务器状态')
    if (code !== '0') throw new Error(shown || `部署脚本退出码 ${code}`)
  }
  appendLog(job.id, '[Deploy] 部署完成')
}

export async function startCiJob(job: CiJob): Promise<'started' | 'queued' | string> {
  const store = useCiStore()
  if (ciRunningId.value) {
    if (!queue.includes(job.id)) queue.push(job.id)
    appendLog(job.id, '已有任务在构建，这次已排队')
    void tell(job, `任务提交 · ${job.name}`, 'orange', '已有任务在构建，这次已排队')
    return 'queued'
  }
  const sid = sessionId(job.profileId)
  const snapshot: CiJob = { ...job, autoDeploy: job.autoDeploy && !!sid, lastStatus: 'running', lastLog: '' }
  ciRunningId.value = job.id
  store.update(job.id, { lastStatus: 'running', lastAt: Date.now(), lastLog: '' })
  pending.set(job.id, snapshot)
  void tell(job, `任务提交 · ${job.name}`, 'blue', job.autoDeploy && !sid ? '已提交，开始打包。当前没有连接服务器，打包后不会部署' : '已提交，开始在本机打包')
  try {
    await ciStart({
      id: job.id,
      name: job.name,
      gitUrl: job.gitUrl,
      branch: job.branch || 'main',
      gitUser: job.gitUser,
      gitToken: job.gitToken,
      buildCmd: job.buildCmd,
      artifact: job.artifact,
    })
  } catch (e) {
    ciRunningId.value = ciRunningId.value === job.id ? '' : ciRunningId.value
    pending.delete(job.id)
    store.update(job.id, { lastStatus: 'fail', lastLog: String(e) })
    void tell(job, `任务提交失败 · ${job.name}`, 'red', String(e))
    return String(e)
  }
  return 'started'
}

function pump() {
  const store = useCiStore()
  while (queue.length && !ciRunningId.value) {
    const id = queue.shift()
    const job = id ? store.jobs.find((item) => item.id === id) : undefined
    if (job) {
      void startCiJob(job)
      return
    }
  }
}

export async function pushCiWebhook(config = readCiWebhook()) {
  saveCiWebhook(config)
  const store = useCiStore()
  return ciWebhookApply({
    enabled: config.enabled,
    port: config.port,
    secret: config.secret,
    feishuUrl: config.feishuUrl.trim(),
    jobs: store.jobs
      .filter((job) => job.webhook && job.gitUrl.trim())
      .map((job) => ({ id: job.id, gitUrl: job.gitUrl, branch: job.branch || 'main' })),
  })
}

export function ensureCiAuto() {
  if (hooked) return
  hooked = true
  const store = useCiStore()
  watch(
    () =>
      store.jobs
        .filter((j) => j.webhook && j.gitUrl.trim())
        .map((j) => `${j.id}:${j.gitUrl.trim()}:${j.branch || 'main'}`)
        .join('|'),
    () => {
      if (readCiWebhook().enabled) void pushCiWebhook().catch(() => undefined)
    },
  )
  void listenCiLog((event) => appendLog(event.id, event.line)).catch(() => undefined)
  void listenCiDone((event) => {
    const job = pending.get(event.id)
    if (!job) return
    pending.delete(event.id)
    const finish = async () => {
      if (!event.ok) {
        const cancelled = /已取消/.test(event.error || '')
        store.update(event.id, { lastStatus: 'fail' })
        await tell(job, `${cancelled ? '打包已取消' : '打包失败'} · ${job.name}`, cancelled ? 'orange' : 'red', event.error || '构建失败')
        return
      }
      const current = store.jobs.find((item) => item.id === event.id) || job
      await tell(job, `打包成功 · ${job.name}`, 'green', event.artifact ? `产物 ${event.artifact}` : '构建完成')
      if (current.autoDeploy && !job.autoDeploy) {
        await tell(job, `部署未执行 · ${job.name}`, 'orange', '没有连接服务器，只完成了本机构建')
        store.update(event.id, { lastStatus: 'success' })
        return
      }
      try {
        if (job.autoDeploy) {
          await tell(job, `开始部署 · ${job.name}`, 'blue', current.remotePath || '上传产物并执行部署脚本')
          await deployArtifact(current, event.artifact)
          await tell(job, `部署成功 · ${job.name}`, 'green', current.remotePath || '已发布到网站目录')
        }
        store.update(event.id, { lastStatus: 'success' })
      } catch (e) {
        appendLog(event.id, `[错误] ${e}`)
        store.update(event.id, { lastStatus: 'fail' })
        await tell(job, `部署失败 · ${job.name}`, 'red', String(e))
      }
    }
    void finish().finally(() => {
      if (ciRunningId.value === event.id) ciRunningId.value = ''
      pump()
    })
  }).catch(() => undefined)
  void listenCiWebhook((event) => {
    const job = store.jobs.find((item) => item.id === event.jobId && item.webhook)
    if (!job) return
    appendLog(job.id, `[Webhook] ${event.pusher || '有人'} 推送了 ${event.branch}`)
    void tell(job, `触发钩子 · ${job.name}`, 'blue', `${event.pusher || '有人'} 推送了 ${event.branch || job.branch}，准备构建`)
    void startCiJob(job)
  }).catch(() => undefined)
  if (readCiWebhook().enabled) void pushCiWebhook().catch(() => undefined)
}

