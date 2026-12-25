import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { DropdownOption } from 'naive-ui'
import type { AiChipItem, AiDomain, AiQuickPrompt } from '@/components/SqlAiChat.vue'
import type { AiQueryTable } from '@/utils/aiConversations'
import type { AiRunMode } from '@/utils/aiSkills'

export interface AiPageBinding {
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
  domain?: AiDomain
  hostAddress?: string
  defaultMode?: AiRunMode
  chips?: AiChipItem[]
  connectionOptions?: DropdownOption[]
  databaseOptions?: DropdownOption[]
  placeholder?: string
  quickPrompts?: AiQuickPrompt[]
  executeReadonly?: (sql: string) => Promise<string | { text: string; table?: AiQueryTable }>
  exportMarkdown?: () => string
  onApplySql?: (sql: string) => void
  onRunSql?: (sql: string) => void
  onPickConnection?: (key: string) => void
  onPickDatabase?: (key: string) => void
}

const DEFAULT_PAGE_BINDINGS: Record<string, () => AiPageBinding> = {
  database: () => ({
    domain: 'sql', connected: false, requireSession: true,
    context: '数据库工作台尚未就绪', placeholder: '请先选择数据库连接',
  }),
  home: () => ({
    domain: 'sql',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 首页。用户可能咨询数据库 SQL、Linux 服务器运维、API 调试或工具使用问题。',
    placeholder: '问任何开发或运维问题，我来帮你分析…',
    quickPrompts: [
      { id: 'home-sql', label: '优化慢 SQL', text: '帮我分析一条 MySQL 慢查询的常见优化思路和索引设计建议' },
      { id: 'home-linux', label: 'Linux 排查', text: '给出排查 Linux 服务器 CPU 和内存占用过高的常用命令' },
      { id: 'home-api', label: '接口调试', text: '如何快速定位 HTTP 502 / 504 网关超时问题？' },
    ],
  }),
  tunnel: () => ({
    domain: 'ssh',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 内网穿透页面（Cloudflare Tunnel / 本地端口映射）。请重点解答内网穿透、本地服务暴露、Nginx 反代和端口连通性问题。',
    placeholder: '咨询内网穿透、端口映射或域名转发问题…',
    quickPrompts: [
      { id: 'tun-check', label: '排查穿透不通', text: '内网穿透隧道已启动但公网访问 502，如何一步步排查原因？' },
      { id: 'tun-local', label: '映射本地服务', text: '如何把本地 3000 / 8080 端口安全地通过内网穿透暴露给微信/Webhook 回调？' },
      { id: 'tun-ws', label: 'WebSocket 支持', text: '内网穿透转发 WebSocket 服务需要注意哪些配置？' },
    ],
  }),
  notes: () => ({
    domain: 'sql',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 云笔记页面（支持 Markdown 文档、脑图、流程图、表格与白板）。请协助撰写技术文档、润色总结或生成 Mermaid 图表。',
    placeholder: '让我帮你写文档大纲、总结内容或生成 Mermaid 图表…',
    quickPrompts: [
      { id: 'note-outline', label: '生成技术方案', text: '帮我写一份后端微服务接口重构技术方案的 Markdown 大纲' },
      { id: 'note-mermaid', label: '画流程图', text: '用 Mermaid flowchart 画一个用户下单支付与回调通知的流程图' },
      { id: 'note-summary', label: '周报模板', text: '帮我生成一份清晰简洁的研发工作周报 Markdown 模板' },
    ],
  }),
  tools: () => ({
    domain: 'sql',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 效率工具箱页面（正则、编解码、JSON、Cron、图片/PDF/文件处理等）。请直接给出精准答案、表达式或转换示例。',
    placeholder: '问我正则、Cron 表达式、JSON 转换或命令用法…',
    quickPrompts: [
      { id: 'tool-regex', label: '写正则表达式', text: '写一个匹配中国大陆手机号和常见邮箱地址的正则表达式并解释' },
      { id: 'tool-cron', label: '生成 Cron', text: '给出「每天凌晨 2:30 执行」和「每 15 分钟执行一次」的标准 Cron 表达式' },
      { id: 'tool-jq', label: 'JSON 处理', text: '如何把嵌套 JSON 数组按某个字段分组统计？给出 JS/Python 简短示例' },
    ],
  }),
  software: () => ({
    domain: 'sql',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 软件服务页。协助用户配置服务、分析日志和排查启动问题。',
    placeholder: '描述服务名称、运行环境和报错信息…',
    quickPrompts: [
      { id: 'service-start', label: '排查服务启动失败', text: '服务启动失败，应该先检查哪些配置和日志？' },
      { id: 'service-port', label: '检查端口占用', text: '怎样确认服务监听的端口是否被占用？' },
      { id: 'service-log', label: '分析服务日志', text: '请分析以下脱敏日志，给出可能的原因和验证步骤：' },
    ],
  }),
  settings: () => ({
    domain: 'sql',
    connected: false,
    requireSession: false,
    context: '当前位于 Xboard 设置页面（主题、布局、AI 模型与 API Key、账号与云同步）。请协助解答配置项、模型选择与快捷键使用。',
    placeholder: '咨询 Xboard 配置、AI 模型选择或快捷键…',
    quickPrompts: [
      { id: 'set-model', label: '模型怎么选', text: '日常写 SQL、排查 Linux 日志和调试接口，分别推荐哪种 AI 模型与思考深度？' },
      { id: 'set-connect', label: '排查 AI 连接失败', text: '测试 AI 连接失败，请按服务地址、模型名称、认证和网络逐项说明排查方法。' },
      { id: 'set-key', label: '快捷键汇总', text: '整理一份数据库查询与编辑常用快捷键（执行、格式化、保存、刷新）' },
    ],
  }),
}

export const useAiDrawerStore = defineStore('aiDrawer', () => {
  const open = ref(false)
  const width = ref(420)
  const expanded = ref(false)
  const providers = shallowRef<Record<string, () => AiPageBinding>>({})

  function toggle() {
    open.value = !open.value
  }

  function show() {
    open.value = true
  }

  function close() {
    open.value = false
  }

  function toggleExpand() {
    expanded.value = !expanded.value
    width.value = expanded.value ? Math.min(720, Math.round(window.innerWidth * 0.5)) : 420
  }

  function setWidth(next: number) {
    width.value = Math.max(320, Math.min(820, Math.round(next)))
  }

  function register(pageKey: string, getter: () => AiPageBinding) {
    providers.value = { ...providers.value, [pageKey]: getter }
  }

  function unregister(pageKey: string) {
    const copy = { ...providers.value }
    delete copy[pageKey]
    providers.value = copy
  }

  function resolveBinding(pageKey: string): AiPageBinding {
    const custom = providers.value[pageKey]
    if (custom) return custom()
    const fallback = DEFAULT_PAGE_BINDINGS[pageKey] || DEFAULT_PAGE_BINDINGS.home
    return fallback()
  }

  return {
    open,
    width,
    expanded,
    toggle,
    show,
    close,
    toggleExpand,
    setWidth,
    register,
    unregister,
    resolveBinding,
  }
})
