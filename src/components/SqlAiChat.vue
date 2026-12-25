<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NDropdown,
  NIcon,
  NInput,
  NModal,
  NPopover,
  NTooltip,
  useDialog,
  useMessage,
  type DropdownOption,
} from 'naive-ui'
import {
  AddOutline,
  ArrowUpOutline,
  ChatbubbleEllipsesOutline,
  CheckmarkOutline,
  CloseOutline,
  CopyOutline,
  CreateOutline,
  CubeOutline,
  DesktopOutline,
  DocumentTextOutline,
  ExpandOutline,
  ContractOutline,
  SettingsOutline,
  KeyOutline,
  PauseOutline,
  PlayOutline,
  ReorderFourOutline,
  ServerOutline,
  TerminalOutline,
  TimeOutline,
  TrashOutline,
} from '@vicons/ionicons5'

export type { AiDomain } from '@/utils/aiSkills'
export type AiChipIcon = 'server' | 'cube' | 'desktop' | 'terminal' | 'key'
export type AiChipItem = {
  key: string
  label: string
  title?: string
  icon?: AiChipIcon
  options?: DropdownOption[]
  emit?: 'connection' | 'database'
}
export type AiQuickPrompt = {
  id: string
  label: string
  text: string
  kbd?: string
}
import { api, type AiChatMessage } from '@/api'
import { useSettingsStore } from '@/stores/settings'
import { AI_CHART_PROTOCOL } from '@/utils/aiChartSpec'
import AiMarkdown from '@/components/AiMarkdown.vue'
import { extractCurlBlocks, extractShellBlocks, extractSqlBlocks, isWriteSql, parseAssistantSegments } from '@/utils/extractSql'
import AiChartCard from '@/components/AiChartCard.vue'
import AiResultCard from '@/components/AiResultCard.vue'
import {
  emptyConversation,
  loadActiveConversationId,
  loadConversations,
  saveActiveConversationId,
  saveConversations,
  titleFromMessages,
  type AiChatItem,
  type AiConversation,
  type AiQueryTable,
} from '@/utils/aiConversations'
import { canAutoExecute } from '@/utils/aiExecution'
import { confirmAi } from '@/utils/confirmAi'
import AiBotIcon from '@/components/icons/AiBotIcon.vue'
import AiSparklesIcon from '@/components/icons/AiSparklesIcon.vue'
import { getAiSkill, skillsForMode, type AiDomain, type AiRunMode, type AiSkillId } from '@/utils/aiSkills'
import { loadEffort } from '@/utils/aiModels'
import { createImeGate } from '@/utils/ime'
import AiDrawerWelcome from './AiDrawerWelcome.vue'
import AiModelPicker from '@/components/AiModelPicker.vue'

const props = defineProps<{
  drawerPage?: string
  expanded?: boolean
  prepareContext?: (question: string) => Promise<import('@/utils/nlSchema').PreparedContext>
  context: string
  connected: boolean
  requireSession?: boolean
  connectionName?: string
  connectionId?: string
  database?: string
  tables?: string[]
  selectedTable?: string
  currentSql?: string
  lastError?: string
  executeReadonly?: (sql: string) => Promise<string | { text: string; table?: AiQueryTable }>
  hideDockControls?: boolean
  showChips?: boolean
  domain?: AiDomain
  hostAddress?: string
  defaultMode?: AiRunMode
  chips?: AiChipItem[]
  connectionOptions?: DropdownOption[]
  databaseOptions?: DropdownOption[]
  placeholder?: string
  exportMarkdown?: () => string
  quickPrompts?: AiQuickPrompt[]
}>()

const emit = defineEmits<{
  applySql: [sql: string]
  runSql: [sql: string]
  close: []
  toggleExpand: []
  pickConnection: [key: string]
  pickDatabase: [key: string]
}>()

const pageNames: Record<string, string> = {
  home: '首页', database: '开发', ftp: '运维', api: '测试', software: '软件服务',
  tools: '工具箱', settings: '设置', notes: '云笔记', tunnel: '内网穿透',
}
const general = computed(() => !!props.drawerPage && !['database', 'ftp', 'api'].includes(props.drawerPage))
const chipsVisible = computed(() => props.showChips ?? (!props.hideDockControls && !general.value && !!(props.chips?.length || props.connectionName || props.connectionOptions?.length)))
const welcomePrompts = computed<AiQuickPrompt[]>(() => {
  if (props.quickPrompts?.length) return props.quickPrompts
  const labels = {
    sql: ['编写查询语句', '分析慢查询', '排查 SQL 报错'],
    redis: ['分析内存占用', '检查大 Key', '优化过期策略'],
    ssh: ['检查磁盘空间', '排查 CPU 占用', '分析服务日志'],
    api: ['分析请求参数', '排查接口报错', '设计测试用例'],
  }
  return labels[domain.value].map(label => ({ id: label, label, text: '请帮我' + label + '，并说明具体步骤。' }))
})
const domain = computed<AiDomain>(() => props.domain || 'sql')
const requireSession = computed(() => props.requireSession !== false)
const chipIconMap = {
  server: ServerOutline,
  cube: CubeOutline,
  desktop: DesktopOutline,
  terminal: TerminalOutline,
  key: KeyOutline,
} as const

const resolvedChips = computed<AiChipItem[]>(() => {
  if (props.chips?.length) return props.chips
  return [
    {
      key: 'connection',
      label: props.connectionName || '未连接',
      title: props.connectionName || '未连接',
      icon: 'server',
      options: props.connectionOptions,
      emit: 'connection',
    },
    {
      key: 'database',
      label: props.database || '未选择',
      title: props.database || '未选择库',
      icon: 'cube',
      options: props.databaseOptions,
      emit: 'database',
    },
  ]
})

const composerPlaceholder = computed(() => {
  if (props.placeholder) return props.placeholder
  if (domain.value === 'ssh') return '输入你的问题，我来帮你写命令、排查这台服务器…'
  if (domain.value === 'redis') return '输入你的问题，我来帮你分析 Redis… 输入 @ 可引用 key'
  if (domain.value === 'api') return '说说要请求的接口，我帮你写并发送…'
  return '输入你的问题，我来帮你分析… 输入 @ 可添加表作为上下文'
})

const router = useRouter()
const message = useMessage()
const dialog = useDialog()
const settingsStore = useSettingsStore()

const input = ref('')
const sending = ref(false)
const listRef = ref<HTMLElement | null>(null)
const rootRef = ref<HTMLElement | null>(null)
const mentionOpen = ref(false)
const mentionQuery = ref('')
let seq = 0
let runToken = 0

function isActive(token: number) {
  return token === runToken
}

function markPaused() {
  for (const item of current.value.messages) {
    if (!item.pending) continue
    item.pending = false
    item.content = '已暂停'
  }
}

function stop() {
  if (!sending.value) return
  runToken += 1
  sending.value = false
  markPaused()
  persist()
}

const conversations = ref<AiConversation[]>([])
const current = ref<AiConversation>(emptyConversation())

const configured = computed(() => {
  const settings = settingsStore.settings
  return Boolean(settings.ai_api_key?.trim() ||
    (settings.ai_provider === 'custom' && settings.ai_base_url?.trim() && settings.ai_model?.trim()))
})
const skill = computed(() => getAiSkill(current.value.skillId, domain.value))
const runMode = ref<AiRunMode>(props.defaultMode || 'ask')

watch(
  () => props.defaultMode,
  (mode) => {
    if (mode) runMode.value = mode
  },
)
const modeOpen = ref(false)
const modeSkills = computed(() => skillsForMode(runMode.value, domain.value))
const modeSkill = computed(
  () => modeSkills.value.find((s) => s.id === skill.value.id) ?? modeSkills.value[0],
)

watch(domain, (next, prev) => {
  if (prev && prev !== next) {
    runToken++
    sending.value = false
    markPaused()
    persist(prev)
    hydrate(next)
  }
  const allowed = skillsForMode(runMode.value, next)
  if (!allowed.some((s) => s.id === current.value.skillId)) {
    current.value.skillId = 'auto'
    persist(next)
  }
})
const historyOpen = ref(false)
const historyQuery = ref('')
const filteredHistory = computed(() => {
  const q = historyQuery.value.trim().toLowerCase()
  return conversations.value.filter(c => !q || c.title.toLowerCase().includes(q)
    || c.messages.some(m => m.content.toLowerCase().includes(q)))
})

function storageScope(target: AiDomain) {
  return general.value ? `drawer:${props.drawerPage}` as const : target
}

const mentionTables = computed(() => {
  const q = mentionQuery.value.toLowerCase()
  const tables = props.tables ?? []
  return (q ? tables.filter((t) => t.toLowerCase().includes(q)) : tables).slice(0, 12)
})

const plusOptions = computed<DropdownOption[]>(() => {
  if (general.value || domain.value === 'api') return []
  if (domain.value === 'ssh') {
    return [
      { label: '引用主机信息', key: 'host' },
      { label: '请写一条巡检命令', key: 'inspect' },
    ]
  }
  if (domain.value === 'redis') {
    return [
      { label: '引用当前库', key: 'redis-db' },
      { label: '插入 @ key', key: 'mention' },
    ]
  }
  return [
    { label: '引用当前 SQL', key: 'sql' },
    { label: '引用当前表', key: 'table' },
    { label: '插入 @ 表名', key: 'mention' },
  ]
})

function persist(targetDomain = domain.value) {
  const list = conversations.value.filter((c) => c.id !== current.value.id)
  current.value.updatedAt = Date.now()
  if (current.value.messages.length) current.value.title = titleFromMessages(current.value.messages)
  conversations.value = (current.value.messages.length ? [current.value, ...list] : list).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  )
  saveConversations(conversations.value, storageScope(targetDomain))
  saveActiveConversationId(current.value.id, storageScope(targetDomain))
}

function hydrate(targetDomain = domain.value) {
  conversations.value = loadConversations(storageScope(targetDomain))
  const activeId = loadActiveConversationId(storageScope(targetDomain))
  const found = activeId ? conversations.value.find((c) => c.id === activeId) : conversations.value[0]
  current.value = found
    ? {
        ...found,
        messages: found.messages.map((item) =>
          item.pending ? { ...item, pending: false, content: '已暂停' } : { ...item },
        ),
      }
    : emptyConversation()
  seq = current.value.messages.reduce((m, item) => Math.max(m, item.id), 0)
  input.value = ''
}

function goSettings() {
  router.push({ name: 'settings', query: { section: 'ai' } })
}

async function scrollBottom() {
  await nextTick()
  const el = listRef.value
  if (el) el.scrollTop = el.scrollHeight
}

function newConversation() {
  if (sending.value) stop()
  persist()
  current.value = emptyConversation(current.value.skillId)
  seq = 0
  input.value = ''
  mentionOpen.value = false
  persist()
  nextTick(() => composerInput.value?.focus())
}

function openConversation(id: string) {
  historyOpen.value = false
  if (id === current.value.id) return
  const found = conversations.value.find((c) => c.id === id)
  if (!found) return
  if (sending.value) stop()
  persist()
  current.value = found
  saveActiveConversationId(id, storageScope(domain.value))
  input.value = ''
  mentionOpen.value = false
  seq = found.messages.reduce((m, item) => Math.max(m, item.id), 0)
  void scrollBottom()
}

function deleteConversation() {
  const deleting = current.value.id
  dialog.warning({
    title: '删除对话',
    content: '确定删除当前对话吗？此操作不可恢复。',
    positiveText: '删除',
    negativeText: '取消',
    closable: true,
    positiveButtonProps: { type: 'primary' },
    onPositiveClick: () => {
      if (!rootRef.value?.isConnected || current.value.id !== deleting) return
      stop()
      input.value = ''
      mentionOpen.value = false
      conversations.value = conversations.value.filter((c) => c.id !== current.value.id)
      saveConversations(conversations.value, storageScope(domain.value))
      current.value = conversations.value[0] ? { ...conversations.value[0] } : emptyConversation()
      seq = current.value.messages.reduce((max, item) => Math.max(max, item.id), 0)
      saveActiveConversationId(current.value.id, storageScope(domain.value))
      void scrollBottom()
    },
  })
}

async function copyConversation() {
  const text = current.value.messages
    .map((m) => `${m.role === 'user' ? '我' : 'AI'}:\n${m.content}`)
    .join('\n\n')
  if (!text.trim()) {
    message.warning('还没有可复制的内容')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制对话', { duration: 1200 })
  } catch {
    message.error('复制失败')
  }
}

function setSkill(id: string) {
  current.value.skillId = id as AiSkillId
  modeOpen.value = false
  persist()
  if (id === 'fix' && props.lastError?.trim()) {
    input.value = `这条 SQL 报错了，帮我修：\n${props.lastError}\n\n当前 SQL：\n${props.currentSql?.trim() || '（编辑器为空）'}`
  } else if (
    (id === 'explain' || id === 'optimize' || id === 'convert' || id === 'execute') &&
    !input.value.trim() &&
    props.currentSql?.trim()
  ) {
    input.value = props.currentSql.trim()
  }
}

function setRunMode(mode: AiRunMode) {
  runMode.value = mode
  const allowed = skillsForMode(mode, domain.value)
  if (!allowed.some((s) => s.id === current.value.skillId)) {
    current.value.skillId = 'auto'
    persist()
  }
}

function insertMention(table: string) {
  const at = input.value.lastIndexOf('@')
  if (at >= 0) input.value = `${input.value.slice(0, at)}@${table} `
  else input.value = `${input.value}@${table} `
  mentionOpen.value = false
}

function handlePlus(key: string) {
  if (key === 'sql') {
    const sql = props.currentSql?.trim()
    if (!sql) {
      message.warning('编辑器里还没有 SQL')
      return
    }
    input.value = `${input.value}${input.value ? '\n' : ''}当前 SQL：\n\`\`\`sql\n${sql}\n\`\`\`\n`
    return
  }
  if (key === 'table') {
    if (!props.selectedTable) {
      message.warning('还没有选中表')
      return
    }
    input.value = `${input.value}${input.value ? ' ' : ''}@${props.selectedTable} `
    return
  }
  if (key === 'host') {
    const extra = props.database ? `（${props.database}）` : ''
    input.value = `${input.value}${input.value ? '\n' : ''}当前主机：${props.connectionName || '未选择'}${extra}\n`
    return
  }
  if (key === 'inspect') {
    input.value = `${input.value}${input.value ? '\n' : ''}帮我写一组安全的巡检命令（磁盘、内存、负载、关键服务），不要改配置。`
    return
  }
  if (key === 'redis-db') {
    input.value = `${input.value}${input.value ? ' ' : ''}当前 Redis 库：${props.database || 'db0'} `
    return
  }
  input.value += '@'
  mentionOpen.value = true
  mentionQuery.value = ''
}

const composerInput = ref<InstanceType<typeof NInput> | null>(null)

function insertPrompt(text: string) {
  if (sending.value) return
  input.value = input.value.trim() ? input.value + '\n' + text : text
  onInput()
  nextTick(() => composerInput.value?.focus())
}

function onInput() {
  const m = input.value.match(/@([a-zA-Z0-9_]*)$/)
  if (m) {
    mentionOpen.value = true
    mentionQuery.value = m[1]
  } else {
    mentionOpen.value = false
  }
}

function fillServerHost(text: string) {
  const host = props.hostAddress?.trim()
  if (!host || !text) return text
  return text
    .replace(/<?这台服务器的公网\s*IP>?/gi, host)
    .replace(/<服务器公网IP>/gi, host)
    .replace(/这台服务器的公网地址/g, host)
}

function mentionedTables(text: string) {
  const names = new Set<string>()
  const re = /@([a-zA-Z0-9_]+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if ((props.tables ?? []).includes(match[1])) names.add(match[1])
  }
  return [...names]
}

function buildSystemPrompt(userText: string, context = props.context) {
  if (general.value) {
    return ['你是 Xboard 助手。根据当前页面回答，不要假设已连接数据库或可以执行操作。不要索取密钥。',
      props.context, AI_CHART_PROTOCOL].join('\n')
  }
  const extra = mentionedTables(userText)
  const modeLine = `当前模式：${runMode.value === 'agent' ? 'Agent' : 'Ask'} · ${skill.value.title}`
  if (domain.value === 'ssh') {
    return [
      '你是 Xboard 内置的 SSH / Linux 助手，根据当前已连接的远程主机回答问题、给排查步骤或命令。',
      '规则：',
      '1. 需要给命令时放在 ```bash 代码块中。不要输出 SQL。',
      '2. 不要编造这台机器上不存在的路径、服务或配置。',
      '3. 涉及 rm、mkfs、reboot、改防火墙等危险操作，先说明风险再给命令。',
      props.executeReadonly
        ? '4. 你已经连上这台主机。用户确认后系统会执行检查命令并返回真实输出。禁止说无法连接或让用户自己去跑。一次只给一条最关键的检查命令。'
        : '4. 不要假装已经连上机器执行过。',
      props.hostAddress
        ? `5. 这台主机的公网 IP / 访问地址就是 ${props.hostAddress}。写面板、网站、API 链接时必须用 http://${props.hostAddress}:端口 ，禁止写「这台服务器的公网IP」或任何占位符。链接写成可点击的 http(s) URL。`
        : '',
      AI_CHART_PROTOCOL,
      '',
      modeLine,
      skill.value.prompt,
      '',
      '当前上下文：',
      props.context || '（暂无主机上下文）',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (domain.value === 'api') {
    return [
      '你是 Xboard 内置的接口测试 / 抓包助手，根据当前调试台里的请求帮用户写 HTTP、解释抓到的接口或直接发请求。',
      '规则：',
      '1. 需要给出请求时放在 ```curl 代码块中，必须是完整 curl 命令（含 -X 和 URL）。',
      '2. 不要编造用户没提供的 Token、密码。可以用当前请求里已有的 Header。',
      props.executeReadonly
        ? '3. Agent 模式下系统会真实发送你给出的 curl，并把状态码和响应正文返回给你。禁止说无法发请求。一次只给一条 curl。'
        : '3. 不要假装已经发送过请求。',
      '4. 不要输出 SQL 或 Linux 命令，除非用户明确问。',
      '5. 每次真实请求完成后，先总结响应，再单独询问：是否把当前请求导出为 Markdown 代码？用户回复「导出」即可。不要在没问过的情况下直接贴大段代码。',
      '6. 用户确认导出时，只需简短回复已准备导出，不要自己生成完整代码文件；系统会提供 Markdown 预览、复制和下载。',
      '7. 上下文若有「各域名接口清单」或搜索关键词：用户问某域名 / 关键词「下面的接口」时，必须按清单把这些 URL 分别说明用途（结合路径名、方法、请求体和响应样例）。禁止说看不到、禁止只分析点中的那一条、禁止把无关域名（如 cursor.sh）当成答案。',
      '8. 列出多个接口时优先用 Markdown 表格，列：方法、路径、用途。每个域名用二级标题。示例或 JSON 放在 ```json 代码块中。不要把说明和标题挤在同一行。',
      '',
      modeLine,
      skill.value.prompt,
      '',
      '当前上下文：',
      props.context || '（暂无请求上下文）',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (domain.value === 'redis') {
    return [
      '你是 Xboard 内置的 Redis 助手，根据当前选中的 Redis 连接回答或生成可执行命令。',
      '规则：',
      '1. 需要给命令时放在 ```redis 代码块中。',
      '2. 不要编造不存在的 key。KEYS 默认加合理匹配，避免 KEYS *。',
      '3. FLUSHDB / FLUSHALL / DEL 等写操作先说明风险。',
      '4. 不要假装已经执行。',
      AI_CHART_PROTOCOL,
      '',
      modeLine,
      skill.value.prompt,
      extra.length ? `用户用 @ 引用的 key：${extra.join(', ')}` : '',
      '',
      '当前上下文：',
      props.context || '（暂无 Redis 上下文）',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [
    '你是 Xboard 数据库助手。使用当前上下文指定的数据库方言，当前库表信息优先于历史对话。',
    '规则：',
    '1. 需要给出 SQL 时必须放在 ```sql 代码块中，可直接复制执行。',
    '2. 查询按当前方言限制返回行数，默认不超过 100。',
    '3. 不要编造不存在的库、表或字段。',
    '4. INSERT / UPDATE / DELETE / DDL 先用一句话说明风险，再给 SQL。',
    '5. 使用当前数据库；需要跨库时写清库名。',
    '6. 用户要导出 / 下载 CSV 或 Excel 时：给出只读查询 SQL 即可。禁止说无法生成文件，禁止把整表 CSV 贴进回复。系统会提供预览和下载。',
    AI_CHART_PROTOCOL,
    '',
    modeLine,
    props.executeReadonly
      ? '你已经连上当前数据库，系统会按用户设置确认或执行只读 SQL，收到结果后再作答。禁止说你无法执行，禁止让用户自己跑探查 SQL。表结构已在上下文中时直接写最终查询，不要先查 information_schema。写操作只给 SQL，不要假装已执行。'
      : runMode.value === 'agent'
        ? 'Agent 模式：给出可直接执行的 SQL，并简要说明将如何改数据；不要假装已经执行。'
        : 'Ask 模式：以解答和说明为主，需要 SQL 时再给出。',
    skill.value.prompt,
    extra.length ? `用户用 @ 引用的表：${extra.join(', ')}` : '',
    props.currentSql?.trim() ? `编辑器 SQL：\n${props.currentSql.trim().slice(0, 3000)}` : '',
    props.lastError?.trim() ? `最近一次执行错误：\n${props.lastError.trim()}` : '',
    '',
    '当前上下文：',
    context || '（暂无库表上下文）',
  ]
    .filter(Boolean)
    .join('\n')
}

function aiTargetKey() {
  return JSON.stringify([domain.value, props.connectionId, props.connectionName, props.hostAddress, props.database, props.connected, props.selectedTable])
}

function aiTarget() {
  return [domain.value, props.connectionName, props.hostAddress, props.database].filter(Boolean).join(' / ')
}

async function agentFollowUp(userText: string, reply: string, token: number) {
  if (!isActive(token) || general.value) return
  if (runMode.value !== 'agent' || !props.executeReadonly) return
  const def = modeSkill.value
  if (def.agentRun !== 'readonly') return
  const isHost = domain.value === 'ssh'
  const isApi = domain.value === 'api'
  let snippet = isApi
    ? extractCurlBlocks(reply)[0] || extractShellBlocks(reply)[0] || ''
    : isHost
      ? extractShellBlocks(reply)[0] || extractSqlBlocks(reply)[0] || ''
      : extractSqlBlocks(reply)[0] || ''
  if (!snippet && def.id === 'schema' && props.selectedTable) {
    snippet = `SHOW CREATE TABLE \`${props.selectedTable.replace(/`/g, '``')}\``
  }
  if (!snippet && (def.id === 'execute' || def.id === 'query') && props.currentSql?.trim()) {
    snippet = props.currentSql.trim()
  }
  if (!snippet && isApi && props.currentSql?.trim() && /压测|测试|打一下|开始跑/.test(userText)) {
    snippet = props.currentSql.trim()
  }
  if (!snippet) return
  if (!isHost && !isApi && isWriteSql(snippet)) {
    current.value.messages.push({
      id: ++seq,
      role: 'assistant',
      content: '这是写操作，我不会自动执行。确认无误后请点 SQL 卡片上的「执行」。',
    })
    return
  }
  const target = aiTargetKey()
  const auto = canAutoExecute(settingsStore.settings, domain.value, 'agent', snippet)
  if (!auto && !await confirmAi(dialog, aiTarget(), snippet)) return
  if (!isActive(token) || target !== aiTargetKey()) return
  const pending: AiChatItem = {
    id: ++seq,
    role: 'assistant',
    content: isApi ? '正在处理…' : isHost ? '正在这台主机上执行检查命令…' : '正在执行只读查询…',
    pending: true,
  }
  current.value.messages.push(pending)
  await scrollBottom()
  try {
    if (!isActive(token) || target !== aiTargetKey()) return
    const executed = await props.executeReadonly(snippet)
    if (!isActive(token)) return
    const summary = typeof executed === 'string' ? executed : executed.text
    const loadStarted = isApi && /压测已启动/.test(summary)
    pending.content = loadStarted
      ? '正在确认压测已开始…'
      : isApi
        ? '正在根据接口响应生成回答…'
        : isHost
          ? '正在根据命令输出生成回答…'
          : '正在根据查询结果生成回答…'
    const table = typeof executed === 'string' ? undefined : executed.table
    const wantChart =
      def.id === 'chart' || /图|饼|趋势|统计|分析|分布|对比|报表|占比|chart|pie/.test(userText)
    const wantExport = /导出|下载|给我下|excel|xlsx|xls|csv|表格文件/.test(userText)
    const explain = await api.aiChat(
      [
        {
          role: 'system',
          content: isApi
            ? loadStarted
              ? '压测台已经自动填入请求并开始整场压测。用一两句话告诉用户：已开始，去看左侧实时指标；跑完后再分析报告。不要编造 RPS/延迟数字，不要再发探测，不要询问导出 Markdown。'
              : '你是 Xboard 的接口测试助手。根据已经真实发出的 HTTP 响应回答，不要编造响应里没有的字段。先给状态码结论，再摘关键 JSON。回答最后必须询问：需要把当前请求导出为 Markdown 代码吗？回复「导出」即可。不要在这一步直接输出完整代码。'
            : isHost
            ? [
                '你是 Xboard 的 Linux 助手。根据已经在这台主机上真实执行的命令输出回答，不要编造输出里没有的信息。先给结论，再引用关键几行。不要再让用户自己执行。',
                props.hostAddress
                  ? `这台主机公网 IP 就是 ${props.hostAddress}，写访问链接必须用 http://${props.hostAddress}:端口，禁止占位符。`
                  : '',
                wantChart
                  ? `用户要图表。必须用真实数字输出 Markdown 标题和 \`\`\`chart-json，禁止 mermaid pie showData。\n${AI_CHART_PROTOCOL}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n')
            : [
                '你是 Xboard 的 MySQL 助手。根据已经真实执行的查询结果回答，不要编造结果里没有的数据。',
                wantExport
                  ? '用户要下载 CSV 或 Excel。不要说无法生成文件，不要粘贴 CSV 原文。系统会在消息下方提供结果预览和下载按钮。用一两句话说明行数和注意点即可。'
                  : wantChart
                    ? `先给一句结论，再用 Markdown 表列出关键指标，最后必须输出 chart-json。\n${AI_CHART_PROTOCOL}`
                    : '先给一句结论，再必要时引用关键行。不要把整表 CSV 贴进回复。如果是时间趋势或分类统计，也请输出 chart-json。',
              ].join('\n'),
        },
        {
          role: 'user',
          content: isApi
            ? `用户问题：${userText}\n\n已发送请求：\n\`\`\`curl\n${snippet}\n\`\`\`\n\n真实响应：\n${summary}`
            : isHost
            ? `用户问题：${userText}\n\n已执行命令：\n\`\`\`bash\n${snippet}\n\`\`\`\n\n真实输出：\n${summary}`
            : `用户问题：${userText}\n\n已执行 SQL：\n\`\`\`sql\n${snippet}\n\`\`\`\n\n真实结果：\n${summary}`,
        },
      ],
      undefined,
      loadEffort() === 'default' ? null : loadEffort(),
    )
    if (!isActive(token)) return
    pending.pending = false
    pending.content = fillServerHost(explain || summary)
    pending.table = table
  } catch (e) {
    if (!isActive(token)) return
    pending.pending = false
    pending.content = `自动执行失败：${String(e)}`
  }
}

async function send() {
  const text = input.value.trim()
  if (!text || sending.value) return
  if (!configured.value) {
    message.warning('请先在设置里配置 AI API')
    goSettings()
    return
  }
  if (requireSession.value && !props.connected) {
    message.warning(
      domain.value === 'ssh'
        ? '请先连接这台主机'
        : domain.value === 'redis'
          ? '请先连接 Redis'
          : domain.value === 'api'
            ? '请先填写请求 URL'
            : '请先连接数据库',
    )
    return
  }

  const history: AiChatMessage[] = current.value.messages.map((item) => ({
    role: item.role,
    content: item.content,
  }))
  current.value.messages.push({ id: ++seq, role: 'user', content: text })
  input.value = ''
  mentionOpen.value = false
  if (domain.value === 'api' && props.exportMarkdown && /导出/.test(text)) {
    const md = props.exportMarkdown()
    current.value.messages.push({
      id: ++seq,
      role: 'assistant',
      content: '已根据当前请求生成 Markdown 代码，可复制、预览或下载。',
      exportMd: md,
    })
    persist()
    await scrollBottom()
    return
  }
  const token = ++runToken
  const requestTarget = aiTargetKey()
  sending.value = true
  persist()
  await scrollBottom()

  if (!isActive(token)) return
  try {
    const prepared = await props.prepareContext?.(text)
    const context = typeof prepared === 'object' ? prepared.text : prepared
    if (!isActive(token)) return
    if (requestTarget !== aiTargetKey()) throw new Error('连接或数据库已切换，请重新提问')
    const payload: AiChatMessage[] = [
      { role: 'system', content: buildSystemPrompt(text, context) },
      ...history,
      { role: 'user', content: text },
    ]
    const rawReply = fillServerHost(await api.aiChat(payload, undefined, loadEffort() === 'default' ? null : loadEffort()) || '（空响应）')
    if (!isActive(token)) return
    const reply = typeof prepared === 'object' ? prepared.expand(rawReply) : rawReply
    current.value.messages.push({ id: ++seq, role: 'assistant', content: reply })
    if (requestTarget !== aiTargetKey()) {
      message.info('连接或数据库已切换，已跳过 AI 执行')
      return
    }
    await agentFollowUp(text, reply || '', token)
  } catch (e) {
    if (!isActive(token)) return
    message.error(String(e))
    current.value.messages.push({
      id: ++seq,
      role: 'assistant',
      content: `调用失败：${String(e)}`,
    })
  } finally {
    if (isActive(token)) {
      sending.value = false
      persist()
      await scrollBottom()
    }
  }
}

function sendQuick(item: AiQuickPrompt) {
  if (sending.value) return
  input.value = item.text
  void send()
}

const ime = createImeGate()

function onKeydown(e: KeyboardEvent) {
  if (ime.blocked(e)) return
  if (mentionOpen.value && e.key === 'Escape') {
    mentionOpen.value = false
    return
  }
  if (mentionOpen.value && e.key === 'Enter' && mentionTables.value[0]) {
    e.preventDefault()
    insertMention(mentionTables.value[0])
    return
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    e.stopPropagation()
    void send()
  }
}

let chatPaneActive = true

function onGlobalKey(e: KeyboardEvent) {
  if (!chatPaneActive || (!props.drawerPage && document.querySelector('.global-ai-drawer'))) return
  if (ime.blocked(e)) return
  if (!configured.value) return
  if (!rootRef.value?.isConnected) return
  if (getComputedStyle(rootRef.value).display === 'none') return
  const meta = e.metaKey || e.ctrlKey
  if (!meta) return
  if (e.shiftKey && e.key.toLowerCase() === 'n') {
    e.preventDefault()
    newConversation()
    return
  }
  if (e.shiftKey) return
  const prompts = props.drawerPage ? welcomePrompts.value : props.quickPrompts || []
  const idx = Number(e.key)
  if (idx >= 1 && idx <= prompts.length) {
    e.preventDefault()
    if (props.drawerPage) insertPrompt(prompts[idx - 1].text)
    else sendQuick(prompts[idx - 1])
  }
}

function applySql(sql: string) {
  emit('applySql', sql)
}

async function runSql(sql: string) {
  const target = aiTargetKey()
  const auto = canAutoExecute(settingsStore.settings, domain.value, 'card', sql)
  if ((auto || await confirmAi(dialog, aiTarget(), sql)) && target === aiTargetKey()) emit('runSql', sql)
}

async function copyBlock(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制', { duration: 1200 })
  } catch {
    message.error('复制失败')
  }
}

const showMdPreview = ref(false)
const mdPreview = ref('')

function parseExportDoc(md: string) {
  const title = md.match(/^#\s+(.+)$/m)?.[1]?.trim() || '请求代码'
  const notes = [...md.matchAll(/^[-*]\s+(.+)$/gm)].map((item) => item[1])
  const sections: { title: string; lang: string; code: string }[] = []
  const re = /##\s+([^\n]+)\n+```(\w+)\n([\s\S]*?)```/g
  let match: RegExpExecArray | null
  while ((match = re.exec(md))) {
    sections.push({ title: match[1].trim(), lang: match[2], code: match[3].replace(/\n$/, '') })
  }
  return { title, notes, sections }
}

function exportFileName(md: string) {
  const title = parseExportDoc(md).title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 40)
  return `${title || 'api-request'}.md`
}

function highlightCode(code: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tokenRe =
    /(#[^\n]*|\/\/[^\n]*)|(['"`])(?:\\.|(?!\2)[^\\\n])*\2|\b(import|from|as|return|print|def|class|True|False|None|requests|json|curl)\b/g
  let out = ''
  let last = 0
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(code)) !== null) {
    if (m.index > last) out += esc(code.slice(last, m.index))
    if (m[1]) out += `<span class="tok-cmt">${esc(m[0])}</span>`
    else if (m[2]) out += `<span class="tok-str">${esc(m[0])}</span>`
    else out += `<span class="tok-kw">${esc(m[0])}</span>`
    last = m.index + m[0].length
  }
  if (last < code.length) out += esc(code.slice(last))
  return out
}

const previewDoc = computed(() => parseExportDoc(mdPreview.value))

function previewMd(md: string) {
  mdPreview.value = md
  showMdPreview.value = true
}

async function downloadMd(md: string) {
  try {
    await api.exportTextFile({
      default_name: 'api-request.md',
      extension: 'md',
      filter_name: 'Markdown',
      content: md,
    })
  } catch (e) {
    if (!String(e).includes('已取消')) message.error(String(e))
  }
}

onMounted(() => {
  chatPaneActive = true
  hydrate()
  window.addEventListener('keydown', onGlobalKey)
})

onActivated(() => {
  chatPaneActive = true
})

onDeactivated(() => {
  chatPaneActive = false
})

onUnmounted(() => {
  chatPaneActive = false
  runToken++
  window.removeEventListener('keydown', onGlobalKey)
})

watch(
  () => current.value.messages.length,
  () => {
    void scrollBottom()
  },
)

watch(
  () => props.connectionName,
  (next, prev) => {
    if (!prev || next === prev) return
    if (current.value.messages.length) newConversation()
    else input.value = ''
  },
)
</script>

<template>
  <div ref="rootRef" class="ai-chat" :class="{ docked: drawerPage }">
    <header class="ai-head">
      <NIcon v-if="drawerPage" class="head-spark" size="19"><AiSparklesIcon /></NIcon>
      <div class="ai-title" :title="current.title">{{ current.title || '新对话' }}</div>
      <div class="ai-head-actions">
        <NTooltip v-if="current.messages.length" trigger="hover">
          <template #trigger>
            <NButton quaternary circle size="small" aria-label="复制对话" @click="copyConversation">
              <template #icon><NIcon><CopyOutline /></NIcon></template>
            </NButton>
          </template>
          复制对话
        </NTooltip>
        <NTooltip trigger="hover">
          <template #trigger>
            <NButton quaternary circle size="small" aria-label="新对话" @click="newConversation">
              <template #icon><NIcon><CreateOutline /></NIcon></template>
            </NButton>
          </template>
          新对话
        </NTooltip>
        <NPopover v-model:show="historyOpen" trigger="click" placement="bottom-end" :show-arrow="false"
          @update:show="historyQuery = ''">
          <template #trigger>
            <NButton quaternary circle size="small" title="历史对话" aria-label="历史对话">
              <template #icon><NIcon><TimeOutline /></NIcon></template>
            </NButton>
          </template>
          <div class="chat-history">
            <NInput v-model:value="historyQuery" clearable size="small" placeholder="搜索标题或对话内容" />
            <div class="history-items">
              <button v-for="entry in filteredHistory" :key="entry.id" type="button"
                :class="{ selected: entry.id === current.id }" @click="openConversation(entry.id)">
                <span>{{ entry.title }}</span>
                <small>{{ new Date(entry.updatedAt).toLocaleDateString() }}</small>
              </button>
              <p v-if="!filteredHistory.length">{{ historyQuery ? '没有匹配的对话' : '暂无历史对话' }}</p>
            </div>
          </div>
        </NPopover>
        <NTooltip v-if="current.messages.length" trigger="hover">
          <template #trigger>
            <NButton quaternary circle size="small" aria-label="删除对话" @click="deleteConversation">
              <template #icon><NIcon><TrashOutline /></NIcon></template>
            </NButton>
          </template>
          删除对话
        </NTooltip>
        <NTooltip v-if="!hideDockControls" trigger="hover">
          <template #trigger>
            <NButton quaternary circle size="small" :aria-label="expanded ? '还原面板' : '加宽面板'" @click="emit('toggleExpand')">
              <template #icon><NIcon><ContractOutline v-if="expanded" /><ExpandOutline v-else /></NIcon></template>
            </NButton>
          </template>
          {{ expanded ? '还原面板' : '加宽面板' }}
        </NTooltip>
        <NTooltip trigger="hover">
          <template #trigger>
            <NButton quaternary circle size="small" title="关闭" aria-label="关闭" @click="emit('close')">
              <template #icon><NIcon><CloseOutline /></NIcon></template>
            </NButton>
          </template>
          关闭
        </NTooltip>
      </div>
    </header>

    <div v-if="!configured" class="ai-empty config">
      <slot name="setup" :configure="goSettings">
        <NIcon class="ai-bot" :size="42"><AiSparklesIcon /></NIcon>
        <p>还没有配置 AI</p>
        <p class="ai-empty-sub">选择服务商并配置模型，也可以接入自定义服务。</p>
        <NButton size="small" type="primary" @click="goSettings">去配置</NButton>
      </slot>
    </div>

    <template v-else>
      <div ref="listRef" class="ai-list">
        <div v-if="!current.messages.length" class="ai-hero">
          <slot name="welcome" :insert="insertPrompt">
            <AiDrawerWelcome :page="pageNames[drawerPage || 'home'] || '工作台'"
              :prompts="welcomePrompts" @insert="insertPrompt" />
          </slot>
        </div>

        <div v-for="item in current.messages" :key="item.id" class="ai-msg" :class="item.role">
          <div v-if="item.role === 'user'" class="ai-bubble user">{{ item.content }}</div>
          <div v-else class="ai-bubble assistant" :class="{ muted: item.pending }">
            <div v-if="item.pending" class="ai-pending">
              <span>{{ item.content }}</span>
              <NButton size="tiny" quaternary @click="stop">暂停</NButton>
            </div>
            <template v-else>
            <template v-for="(seg, idx) in parseAssistantSegments(item.content)" :key="idx">
              <AiMarkdown v-if="seg.type === 'text'" :source="fillServerHost(seg.text)" />
              <AiChartCard v-else-if="seg.type === 'chart'" :spec="seg.spec" :raw="seg.raw" />
              <div v-else-if="seg.type === 'md'" class="export-chip">
                <div class="export-ico"><NIcon size="18"><DocumentTextOutline /></NIcon></div>
                <div class="export-meta">
                  <strong>{{ exportFileName(seg.markdown) }}</strong>
                  <span>{{ parseExportDoc(seg.markdown).title }}</span>
                </div>
                <div class="export-btns">
                  <button type="button" @click="copyBlock(seg.markdown)">复制</button>
                  <button type="button" @click="previewMd(seg.markdown)">预览</button>
                  <button type="button" class="primary" @click="downloadMd(seg.markdown)">下载</button>
                </div>
              </div>
              <div v-else class="sql-card">
                <pre>{{ seg.sql }}</pre>
                <div class="sql-actions">
                  <template v-if="domain === 'sql' && !general">
                    <NButton size="tiny" quaternary @click="applySql(seg.sql)">
                      <template #icon><NIcon><ReorderFourOutline /></NIcon></template>
                      填入编辑器
                    </NButton>
                    <NButton size="tiny" type="primary" :disabled="!connected" @click="runSql(seg.sql)">
                      <template #icon><NIcon><PlayOutline /></NIcon></template>
                      执行
                    </NButton>
                  </template>
                  <template v-else-if="domain === 'api'">
                    <NButton size="tiny" quaternary @click="applySql(seg.sql)">
                      <template #icon><NIcon><ReorderFourOutline /></NIcon></template>
                      填入请求
                    </NButton>
                    <NButton size="tiny" type="primary" @click="runSql(seg.sql)">
                      <template #icon><NIcon><PlayOutline /></NIcon></template>
                      发送请求
                    </NButton>
                  </template>
                  <template v-else>
                    <NButton size="tiny" quaternary @click="copyBlock(seg.sql)">
                      <template #icon><NIcon><CopyOutline /></NIcon></template>
                      复制
                    </NButton>
                    <NButton
                      v-if="domain === 'ssh'"
                      size="tiny"
                      type="primary"
                      :disabled="!connected"
                      @click="runSql(seg.sql)"
                    >
                      <template #icon><NIcon><PlayOutline /></NIcon></template>
                      执行
                    </NButton>
                  </template>
                </div>
              </div>
            </template>
            <NButton v-if="item.content && !item.pending" quaternary size="tiny" title="复制回复"
              aria-label="复制回复" @click="copyBlock(item.content)">
              <template #icon><NIcon><CopyOutline /></NIcon></template>
            </NButton>
            <AiResultCard v-if="item.table?.columns?.length" :table="item.table" />
            <div v-if="item.exportMd" class="export-chip">
              <div class="export-ico"><NIcon size="18"><DocumentTextOutline /></NIcon></div>
              <div class="export-meta">
                <strong>{{ exportFileName(item.exportMd) }}</strong>
                <span>{{ parseExportDoc(item.exportMd).title }}</span>
              </div>
              <div class="export-btns">
                <button type="button" @click="copyBlock(item.exportMd)">复制</button>
                <button type="button" @click="previewMd(item.exportMd)">预览</button>
                <button type="button" class="primary" @click="downloadMd(item.exportMd)">下载</button>
              </div>
            </div>
            </template>
          </div>
        </div>

        <div v-if="sending && !current.messages.some((m) => m.pending)" class="ai-msg assistant">
          <div class="ai-bubble assistant muted ai-pending">
            <span>正在思考...</span>
            <NButton size="tiny" quaternary @click="stop">暂停</NButton>
          </div>
        </div>
      </div>

      <div class="ai-composer" :class="{ sending }">
        <div v-if="!drawerPage && quickPrompts?.length && current.messages.length" class="ai-quick compact">
          <button
            v-for="item in quickPrompts"
            :key="item.id"
            type="button"
            class="ai-quick-btn"
            :disabled="sending"
            @click="sendQuick(item)"
          >
            <span>{{ item.label }}</span>
            <kbd v-if="item.kbd">{{ item.kbd }}</kbd>
          </button>
        </div>
        <div v-if="chipsVisible" class="ai-chips">
          <template v-for="chip in resolvedChips" :key="chip.key">
            <NDropdown
              v-if="chip.options?.length"
              :key="`${chip.key}:${chip.label}`"
              :options="chip.options"
              trigger="click"
              @select="(key: string | number) => chip.emit === 'database' ? emit('pickDatabase', String(key)) : emit('pickConnection', String(key))"
            >
              <button type="button" class="ai-chip clickable" :title="chip.title || chip.label">
                <NIcon size="14"><component :is="chipIconMap[chip.icon || 'server']" /></NIcon>
                {{ chip.label }}
              </button>
            </NDropdown>
            <span v-else class="ai-chip" :title="chip.title || chip.label">
              <NIcon size="14"><component :is="chipIconMap[chip.icon || 'server']" /></NIcon>
              {{ chip.label }}
            </span>
          </template>
        </div>

        <div class="ai-editor" @compositionstart="ime.start" @compositionend="ime.end">
          <NInput
            ref="composerInput"
            v-model:value="input"
            type="textarea"
            :placeholder="composerPlaceholder"
            :autosize="{ minRows: 2, maxRows: 6 }"
            :disabled="sending"
            @update:value="onInput"
            @keydown="onKeydown"
            @compositionstart="ime.start"
            @compositionend="ime.end"
          />
          <div v-if="mentionOpen && mentionTables.length" class="ai-mention">
            <button
              v-for="table in mentionTables"
              :key="table"
              type="button"
              class="ai-mention-item"
              @mousedown.prevent="insertMention(table)"
            >
              {{ table }}
            </button>
          </div>
        </div>

        <div class="ai-composer-bar">
          <div class="ai-composer-left">
            <NDropdown v-if="plusOptions.length" :options="plusOptions" trigger="click" @select="handlePlus">
              <NButton quaternary circle size="tiny">
                <template #icon><NIcon><AddOutline /></NIcon></template>
              </NButton>
            </NDropdown>
            <NButton v-if="drawerPage" quaternary circle size="small" title="AI 设置" aria-label="AI 设置" @click="goSettings">
              <template #icon><NIcon><SettingsOutline /></NIcon></template>
            </NButton>
            <NPopover v-if="!general" v-model:show="modeOpen" trigger="click" placement="top-start" :show-arrow="false">
              <template #trigger>
                <button type="button" class="ai-mode">
                  <NIcon size="14"><component :is="modeSkill.icon" /></NIcon>
                  {{ runMode === 'agent' ? 'Agent' : 'Ask' }} · {{ modeSkill.title }}
                </button>
              </template>
              <div class="ai-mode-pop">
                <div class="ai-mode-tabs">
                  <button type="button" :class="{ on: runMode === 'ask' }" @click="setRunMode('ask')">
                    <NIcon size="14"><ChatbubbleEllipsesOutline /></NIcon>
                    Ask
                  </button>
                  <button type="button" :class="{ on: runMode === 'agent' }" @click="setRunMode('agent')">
                    <NIcon size="14"><AiBotIcon /></NIcon>
                    Agent
                  </button>
                </div>
                <button
                  v-for="item in modeSkills"
                  :key="item.id"
                  type="button"
                  class="ai-mode-item"
                  :class="{ on: skill.id === item.id }"
                  @click="setSkill(item.id)"
                >
                  <NIcon size="14"><component :is="item.icon" /></NIcon>
                  <span>{{ item.title }}</span>
                  <NIcon v-if="skill.id === item.id" size="14" class="ai-mode-check"><CheckmarkOutline /></NIcon>
                </button>
              </div>
            </NPopover>
          </div>
          <div class="ai-composer-right">
            <AiModelPicker />
            <NButton
              v-if="sending"
              type="error"
              circle
              size="small"
              title="暂停"
              @click="stop"
            >
              <template #icon><NIcon><PauseOutline /></NIcon></template>
            </NButton>
            <NButton
              v-else
              type="primary"
              circle
              size="small"
              aria-label="发送消息"
              title="发送（Enter），换行（Shift + Enter）"
              :disabled="!input.trim()"
              @click="send"
            >
              <template #icon><NIcon><ArrowUpOutline /></NIcon></template>
            </NButton>
          </div>
        </div>
      </div>
    </template>

    <NModal v-model:show="showMdPreview" preset="card" title="请求代码" class="code-doc-modal" style="width: 820px">
      <div class="code-doc">
        <div class="code-doc-head">
          <div class="code-doc-title">{{ previewDoc.title }}</div>
          <ul v-if="previewDoc.notes.length" class="code-doc-notes">
            <li v-for="note in previewDoc.notes" :key="note">{{ note }}</li>
          </ul>
        </div>
        <section v-for="block in previewDoc.sections" :key="block.title" class="code-doc-section">
          <div class="code-doc-bar">
            <span>{{ block.title }}</span>
            <button type="button" @click="copyBlock(block.code)">复制</button>
          </div>
          <pre class="code-doc-pre" v-html="highlightCode(block.code)" />
        </section>
        <pre v-if="!previewDoc.sections.length" class="code-doc-pre">{{ mdPreview }}</pre>
      </div>
      <template #footer>
        <div class="sql-actions end">
          <NButton size="small" @click="copyBlock(mdPreview)">复制全部</NButton>
          <NButton size="small" type="primary" @click="downloadMd(mdPreview)">下载 .md</NButton>
        </div>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.ai-chat {
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--xb-surface);
  color: var(--xb-text);
}

.docked .ai-head {
  min-height: 54px;
  padding: 8px 10px 8px 16px;
}
.head-spark { color: var(--xb-primary); flex: none; }
.docked .ai-title { flex: 1; font-size: 14px; }
.docked .ai-list:has(.ai-hero) { container: chat-list / size; }
.docked .ai-list:has(.ai-hero), .docked .ai-empty {
  background: radial-gradient(ellipse 85% 45% at 50% 32%, var(--xb-primary-soft), transparent);
}
.docked .ai-hero {
  height: auto;
  min-height: 100%;
}
.docked .ai-empty { min-height: 0; overflow: auto; justify-content: safe center; }
.docked .ai-bot { color: var(--xb-primary); opacity: 1; }
.docked .ai-empty-sub { color: var(--xb-text-secondary); }
.docked .ai-composer {
  margin: 10px 14px 14px;
  padding: 12px;
  box-shadow: var(--xb-shadow-md);
  border-color: var(--xb-border);
  transition: box-shadow .16s, border-color .16s;
}
.docked .ai-composer:focus-within {
  border-color: var(--xb-primary);
  box-shadow: 0 0 0 3px var(--xb-primary-soft);
}
.docked .ai-composer-bar {
  border-top: 1px solid var(--xb-border-soft);
  padding-top: 9px;
  margin-top: 8px;
}
.docked .ai-composer-right :deep(.model-trigger) { min-width: 0; }
.docked .ai-composer-left { flex-shrink: 0; max-width: 55%; }
.chat-history { width: min(300px, calc(100vw - 48px)); }
.history-items {
  max-height: min(45vh, 360px);
  overflow: auto;
  margin-top: 8px;
}
.history-items button {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 10px;
  border: none;
  background: transparent;
  color: var(--xb-text);
  padding: 9px;
  border-radius: 8px;
  cursor: pointer;
  text-align: left;
}
.history-items button:hover { background: var(--xb-surface-inset); }
.history-items .selected { background: var(--xb-primary-soft); color: var(--xb-primary); }
.history-items span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.history-items small, .history-items p { color: var(--xb-text-secondary); font-size: 12px; }
.history-items p { text-align: center; padding: 16px; }

.ai-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 4px 8px 4px 14px;
  border-bottom: 1px solid var(--xb-border);
}

.ai-title {
  font-size: 13px;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-head-actions {
  display: flex;
  align-items: center;
  gap: 0;
  flex-shrink: 0;
}

.ai-list {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 16px 18px 8px;
}

.ai-hero,
.ai-empty {
  height: 100%;
  min-height: 180px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--xb-text-muted);
  text-align: center;
  font-size: 14px;
}

.ai-empty.config {
  padding: 24px;
}

.ai-empty-sub {
  font-size: 12px;
  max-width: 240px;
  line-height: 1.6;
}

.ai-bot {
  color: var(--xb-text-muted);
  opacity: 0.7;
}

.ai-quick {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  max-width: 360px;
  margin-top: 6px;
}

.ai-quick.compact {
  justify-content: flex-start;
  max-width: none;
  margin: 0 0 8px;
}

.ai-quick-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--xb-border);
  border-radius: 999px;
  background: var(--xb-surface, #fff);
  color: var(--xb-text);
  font-size: 12px;
  cursor: pointer;
}

.ai-quick-btn:hover {
  border-color: var(--xb-primary-border, var(--xb-border));
  background: var(--xb-primary-soft, var(--xb-surface-inset));
}

.ai-quick-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.ai-quick-btn kbd {
  font-family: inherit;
  font-size: 10px;
  font-weight: 650;
  color: var(--xb-text-muted);
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.05));
  border-radius: 4px;
  padding: 1px 4px;
}

.ai-msg {
  margin-bottom: 14px;
  display: flex;
}

.ai-msg.user {
  justify-content: flex-end;
}

.ai-bubble {
  font-size: 13px;
  line-height: 1.65;
  color: var(--xb-text);
  word-break: break-word;
  max-width: 100%;
}

.ai-bubble.user {
  white-space: pre-wrap;
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.04));
  border-radius: 12px 12px 4px 12px;
  padding: 8px 12px;
  max-width: 92%;
}

.ai-bubble.muted {
  color: var(--xb-text-muted);
}

.ai-pending {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sql-card {
  border: 1px solid var(--xb-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.03));
  margin: 6px 0;
}

.sql-card pre {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  font-family: 'Cascadia Code', Consolas, monospace;
  white-space: pre-wrap;
  word-break: break-word;
}

.sql-actions {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px 8px 6px;
  border-top: 1px solid var(--xb-border-soft, var(--xb-border));
}

.sql-actions.end {
  border-top: none;
  padding: 0;
}

.export-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--xb-border);
  border-radius: 10px;
  background: var(--xb-surface, #fff);
}

.export-ico {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: #eef2f6;
  color: #334155;
  flex-shrink: 0;
}

.export-meta {
  min-width: 0;
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.export-meta strong {
  font-size: 13px;
  font-weight: 650;
  color: var(--xb-text);
}

.export-meta span {
  font-size: 12px;
  color: var(--xb-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-btns {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.export-btns button {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--xb-border);
  border-radius: 6px;
  background: transparent;
  color: var(--xb-text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.export-btns button.primary {
  background: var(--xb-primary);
  border-color: var(--xb-primary);
  color: var(--xb-on-primary);
}

.code-doc-modal :deep(.n-card) {
  background: #f7f8fa;
}

.code-doc {
  max-height: 62vh;
  overflow: auto;
  padding-right: 4px;
}

.code-doc-head {
  margin-bottom: 14px;
}

.code-doc-title {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
  word-break: break-all;
}

.code-doc-notes {
  margin: 8px 0 0;
  padding-left: 18px;
  color: #6b7280;
  font-size: 12px;
  line-height: 1.7;
}

.code-doc-section {
  margin-bottom: 14px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
}

.code-doc-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: #f3f4f6;
  color: #374151;
  font-size: 12px;
  font-weight: 600;
}

.code-doc-bar button {
  border: none;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
  font-size: 12px;
}

.code-doc-pre {
  margin: 0;
  padding: 14px 16px;
  background: #f8fafc;
  color: #1f2937;
  font-family: 'Cascadia Code', Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.code-doc-pre :deep(.tok-kw) {
  color: #7c3aed;
  font-weight: 600;
}

.code-doc-pre :deep(.tok-str) {
  color: #0f766e;
}

.code-doc-pre :deep(.tok-cmt) {
  color: #9ca3af;
}

:global(html.dark) .export-ico {
  background: rgba(255, 255, 255, 0.08);
  color: #e5e7eb;
}

:global(html.dark) .code-doc-modal :deep(.n-card),
:global(html.dark) .code-doc-pre,
:global(html.dark) .code-doc-section,
:global(html.dark) .code-doc-bar {
  background: #2b2d31;
  color: #e8eaed;
  border-color: rgba(255, 255, 255, 0.08);
}

.ai-composer {
  flex-shrink: 0;
  margin: 8px 12px 12px;
  padding: 10px 12px 8px;
  border: 1px solid var(--xb-border);
  border-radius: 16px;
  background: var(--xb-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.ai-composer.sending {
  border-color: transparent;
  box-shadow: none;
}

:global(html.dark) .ai-composer {
  border-color: rgba(255, 255, 255, 0.18);
}

:global(html.dark) .ai-composer.sending {
  border-color: transparent;
}

.ai-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.ai-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  height: 22px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.04));
  color: var(--xb-text-secondary);
  font-size: 12px;
  font-family: inherit;
}

.ai-chip.clickable {
  cursor: pointer;
}

.ai-chip.clickable:hover {
  background: var(--n-color-hover, rgba(0, 0, 0, 0.06));
}

.ai-editor {
  position: relative;
}

.ai-editor :deep(.n-input) {
  --n-border: 0 !important;
  --n-border-hover: 0 !important;
  --n-border-focus: 0 !important;
  --n-border-disabled: 0 !important;
  --n-box-shadow-focus: none !important;
  --n-padding-left: 0 !important;
  --n-padding-right: 0 !important;
  box-shadow: none !important;
  background: transparent;
}

.ai-editor :deep(.n-input-wrapper) {
  padding: 0 !important;
}

.ai-editor :deep(.n-input__textarea-el),
.ai-editor :deep(textarea) {
  padding: 0 !important;
  margin: 0 !important;
  font-size: 13px;
  line-height: 1.6;
  caret-color: var(--xb-text);
}

.ai-editor :deep(.n-input__placeholder) {
  left: 0 !important;
  right: 0 !important;
  top: 0 !important;
  padding: 0 !important;
  font-size: 13px;
  line-height: 1.6;
}

.ai-mention {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 100%;
  margin-bottom: 4px;
  max-height: 180px;
  overflow: auto;
  border: 1px solid var(--xb-border);
  border-radius: 8px;
  background: var(--xb-surface);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
  z-index: 4;
}

.ai-mention-item {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 6px 10px;
  font-size: 12px;
  cursor: pointer;
  font-family: 'Cascadia Code', Consolas, monospace;
}

.ai-mention-item:hover {
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.04));
}

.ai-composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.ai-composer-left,
.ai-composer-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ai-mode {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: transparent;
  color: var(--xb-text-secondary);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-mode-pop {
  width: 220px;
  padding: 6px;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 12px;
}

.ai-mode-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin-bottom: 6px;
}

.ai-mode-tabs button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  border: 1px solid var(--n-border-color);
  border-radius: 999px;
  background: transparent;
  color: var(--xb-text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.ai-mode-tabs button.on {
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.06));
  color: var(--xb-text);
  border-color: transparent;
}

.ai-mode-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--xb-text);
  font-size: 13px;
  cursor: pointer;
}

.ai-mode-item span {
  flex: 1 1 auto;
  text-align: left;
}

.ai-mode-check {
  color: var(--xb-text-muted);
  margin-left: auto;
}

.ai-mode-item.on {
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.06));
}

.ai-mode-item:hover {
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.04));
}

.ai-mode:hover {
  background: var(--xb-surface-inset, rgba(0, 0, 0, 0.04));
}

.ai-mode.model {
  color: var(--n-primary-color, #18a058);
}
</style>
