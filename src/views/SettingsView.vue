<script setup lang="ts">
defineOptions({ name: 'SettingsView' })

import { useRoute, useRouter } from 'vue-router'
import { computed, onMounted, ref, watch } from 'vue'
import {
  CheckmarkCircle,
  ColorPaletteOutline,
  ServerOutline,
  SparklesOutline,
  CloudDownloadOutline,
  InformationCircleOutline,
  DesktopOutline,
  FlashOutline,
  MoonOutline,
  SearchOutline,
  SettingsOutline,
  SunnyOutline,
} from '@vicons/ionicons5'
import {
  useMessage,
  NButton,
  NIcon,
  NInput,
  NSelect,
  NSwitch,
  NTag,
} from 'naive-ui'
import { dbPrefs } from '@/stores/databasePreferences'
import { formatSql } from '@/utils/formatSql'
import WorkspaceLayout from '@/components/WorkspaceLayout.vue'
import { api, type AiProvider, type AppInfo } from '@/api'
import { ACCENT_PRESETS } from '@/constants/accents'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useSettingsStore } from '@/stores/settings'
import { startOnboardingTour } from '@/utils/onboardingTour'
import licenseText from '../../LICENSE?raw'
import thirdPartyNotices from '../../THIRD_PARTY_NOTICES.txt?raw'

type SectionId = 'appearance' | 'tray' | 'database' | 'ai' | 'update' | 'about'

interface NavItem {
  id: SectionId
  label: string
  keywords: string
}

const sectionIcons = {
  appearance: ColorPaletteOutline,
  tray: DesktopOutline,
  database: ServerOutline,
  ai: SparklesOutline,
  update: CloudDownloadOutline,
  about: InformationCircleOutline,
}

const navItems: NavItem[] = [
  { id: 'appearance', label: '外观', keywords: '外观 主题 浅色 亮色 暗色 深色 跟随系统 配色 强调色 导航 布局 顶部 侧边' },
  { id: 'tray', label: '常规与托盘', keywords: '常规 系统托盘 最小化 托盘 开机 自启动 关闭 后台 新手 引导 教程 向导 使用指南 入门' },
  { id: 'database', label: '数据库', keywords: '数据库 表注释 注释 搜索 表名 字段类型 列类型 查询结果 sql 编辑器 字号 字体 行号 自动换行 代码提示 自动补全 当前行高亮 格式化 缩进 空格 关键字大小写 ai sql 二次确认 redis 自动执行 redis 只读命令 自动执行 二次确认 查询 新增 插入 修改 更新 删除 增删改查 select insert update delete 自然语言 修正 智能体 redis sql 卡片' },
  { id: 'ai', label: 'AI 助手', keywords: 'ai 助手 服务商 deepseek openai 通义千问 自定义 base url 模型 api key' },
  { id: 'update', label: '更新管理', keywords: '更新 版本 版本号 检查更新 升级 新版本' },
  { id: 'about', label: '关于 Xboard', keywords: '关于 版本 软件 许可 技术 xboard' },
]

const activeSection = ref<SectionId>('appearance')
const searchQuery = ref('')

const editorToggles = [
  { key: 'lineNumbers', title: '显示行号', desc: '在编辑器左侧显示行号，方便定位报错。' },
  { key: 'highlightLine', title: '高亮当前行', desc: '用浅色背景标记光标所在行。' },
  { key: 'wrap', title: '自动换行', desc: '长语句随编辑区宽度折行，不改变 SQL 内容。' },
  { key: 'completion', title: '自动补全', desc: '输入时提示表名、字段和关键字。关闭后仍可手动触发。' },
] as const
const fontOptions = Array.from({ length: 23 }, (_, i) => ({ value: i + 10, label: (i + 10) + ' px' }))
const keywordOptions = [
  { value: 'upper', label: '大写 SELECT' },
  { value: 'lower', label: '小写 select' },
  { value: 'preserve', label: '保持原样' },
]
const indentOptions = [2, 4].map(value => ({ value, label: value + ' 个空格' }))
const sqlPreview = computed(() => formatSql('select id, name FROM users where active = 1', dbPrefs))

const normalizedQuery = computed(() => searchQuery.value.trim().toLowerCase())
const isSearching = computed(() => normalizedQuery.value.length > 0)

function matchesSection(id: SectionId) {
  if (!isSearching.value) return activeSection.value === id
  const item = navItems.find((n) => n.id === id)
  if (!item) return false
  return item.label.toLowerCase().includes(normalizedQuery.value) || item.keywords.includes(normalizedQuery.value)
}

const hasAnySearchMatch = computed(() => navItems.some((item) => matchesSection(item.id)))

const message = useMessage()
const settingsStore = useSettingsStore()
const appUpdate = useAppUpdateStore()

const appInfo = ref<AppInfo | null>(null)
const saving = ref(false)
const testingAi = ref(false)

const aiPresets: Record<Exclude<AiProvider, 'custom'>, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
}

const aiProviderOptions: { value: AiProvider; label: string }[] = [
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'qwen', label: '通义千问' },
  { value: 'custom', label: '自定义' },
]

const themeOptions = [
  { value: 'light' as const, label: '亮色', icon: SunnyOutline },
  { value: 'dark' as const, label: '暗色', icon: MoonOutline },
  { value: 'system' as const, label: '跟随系统', icon: DesktopOutline },
]

const layoutOptions = [
  {
    value: 'top' as const,
    title: '顶部导航',
    desc: '为表格和编辑器留出更多宽度',
  },
  {
    value: 'side' as const,
    title: '侧边导航',
    desc: '从左侧快速切换工作模块',
  },
]

const aiForm = ref({
  ai_provider: (settingsStore.settings.ai_provider || 'deepseek') as AiProvider,
  ai_base_url: settingsStore.settings.ai_base_url || 'https://api.deepseek.com',
  ai_model: settingsStore.settings.ai_model || 'deepseek-chat',
  ai_api_key: settingsStore.settings.ai_api_key || '',
})

watch(
  () => settingsStore.loaded,
  (loaded) => {
    if (!loaded) return
    aiForm.value = {
      ai_provider: (settingsStore.settings.ai_provider || 'deepseek') as AiProvider,
      ai_base_url: settingsStore.settings.ai_base_url || 'https://api.deepseek.com',
      ai_model: settingsStore.settings.ai_model || 'deepseek-chat',
      ai_api_key: settingsStore.settings.ai_api_key || '',
    }
  },
)

function applyAiProvider(provider: AiProvider) {
  aiForm.value.ai_provider = provider
  if (provider !== 'custom') {
    aiForm.value.ai_base_url = aiPresets[provider].baseUrl
    aiForm.value.ai_model = aiPresets[provider].model
  }
}

async function saveAiSettings() {
  saving.value = true
  try {
    await settingsStore.save({
      ai_provider: aiForm.value.ai_provider,
      ai_base_url: aiForm.value.ai_base_url.trim(),
      ai_model: aiForm.value.ai_model.trim(),
      ai_api_key: aiForm.value.ai_api_key.trim(),
    })
    message.success('AI 配置已保存')
  } catch (e) {
    message.error(String(e))
  } finally {
    saving.value = false
  }
}

async function testAiConnection() {
  if (!aiForm.value.ai_base_url.trim()) {
    message.warning('请先填写 Base URL')
    return
  }
  testingAi.value = true
  try {
    const tip = await api.aiTestConnection({
      provider: aiForm.value.ai_provider,
      api_key: aiForm.value.ai_api_key.trim(),
      base_url: aiForm.value.ai_base_url.trim(),
      model: aiForm.value.ai_model.trim(),
    })
    message.success(tip)
  } catch (e) {
    message.error(String(e))
  } finally {
    testingAi.value = false
  }
}

const techTags = ['Rust', 'Tauri 2', 'Vue 3', 'Naive UI', 'MySQL', 'Redis', 'SSH', 'SQLite']

async function checkAppUpdate() {
  try {
    const result = await appUpdate.check({ ignoreSkip: true })
    if (result.found) {
      message.success(`发现新版本 v${result.latest?.version}`)
      return
    }
    message.info(`当前已是最新版本 v${appUpdate.current}`)
  } catch (e) {
    message.error(String(e) || '检查更新失败')
  }
}

onMounted(async () => {
  appInfo.value = await api.getAppInfo()
})

const customAccent = computed(() => {
  const value = settingsStore.settings.accent || 'ink'
  if (value.startsWith('#')) return value
  return ACCENT_PRESETS.find((item) => item.id === value)?.color || '#4f46e5'
})

const activeAccentName = computed(() => {
  const value = settingsStore.settings.accent || 'ink'
  if (value.startsWith('#')) return `自定义 (${value.toUpperCase()})`
  return ACCENT_PRESETS.find((item) => item.id === value)?.name || '默认'
})

function onCustomAccent(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (value) void saveSetting('accent', value)
}

const sqlConfirmActions = [
  { key: 'ai_confirm_query', title: '查询', desc: 'SELECT、SHOW、DESC 等只读语句' },
  { key: 'ai_confirm_insert', title: '新增', desc: 'INSERT INTO 插入新记录' },
  { key: 'ai_confirm_update', title: '修改', desc: 'UPDATE 更新已有记录' },
  { key: 'ai_confirm_delete', title: '删除', desc: 'DELETE FROM 删除记录' },
] as const

const appearanceKeys = new Set(['theme', 'accent'])

async function saveSetting<K extends keyof typeof settingsStore.settings>(
  key: K,
  value: (typeof settingsStore.settings)[K],
) {
  const silent = appearanceKeys.has(String(key))
  if (!silent) saving.value = true
  try {
    await settingsStore.save({ [key]: value })
    if (!silent) message.success('设置已保存')
  } catch (e) {
    message.error(String(e))
  } finally {
    if (!silent) saving.value = false
  }
}

const route = useRoute()
const router = useRouter()
watch(() => [route.name, route.query.section], ([page, section]) => {
  if (page !== 'settings' || section !== 'ai') return
  selectSection('ai')
  void router.replace({ query: { ...route.query, section: undefined } })
}, { immediate: true })

async function replayOnboardingTour() {
  await startOnboardingTour({ force: true })
}

function selectSection(id: SectionId) {
  activeSection.value = id
  if (isSearching.value) searchQuery.value = ''
}
</script>

<template>
  <WorkspaceLayout flat>
    <div class="st-shell">
      <!-- 左侧导航菜单 -->
      <aside class="st-sidebar xb-scroll">
        <div class="st-sidebar-title">
          <NIcon size="15"><SettingsOutline /></NIcon>
          <span>设置</span>
        </div>
        <nav class="st-nav">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            class="st-nav-item"
            :class="{ active: !isSearching && activeSection === item.id }"
            @click="selectSection(item.id)"
          >
            <NIcon size="16"><component :is="sectionIcons[item.id]" /></NIcon>{{ item.label }}
          </button>
        </nav>
      </aside>

      <!-- 右侧内容区 -->
      <main class="st-main xb-scroll">
        <div class="st-container">
          <!-- 顶部搜索栏 -->
          <div class="st-search-wrap">
            <h1>{{ isSearching ? '搜索结果' : navItems.find(item => item.id === activeSection)?.label }}</h1>
            <NInput
              v-model:value="searchQuery"
              clearable
              placeholder="搜索设置"
              class="st-search-input"
            >
              <template #prefix>
                <NIcon size="15" class="st-search-ico"><SearchOutline /></NIcon>
              </template>
            </NInput>
          </div>

          <div v-if="isSearching && !hasAnySearchMatch" class="st-empty">
            未找到与「{{ searchQuery.trim() }}」相关的设置项
          </div>

          <!-- 外观 -->
          <section v-if="matchesSection('appearance')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">外观</h2>

            <div class="st-field-block">
              <div class="st-field-label">主题</div>
              <div class="theme-grid">
                <button
                  v-for="opt in themeOptions"
                  :key="opt.value"
                  type="button"
                  class="theme-card"
                  :aria-pressed="settingsStore.settings.theme === opt.value"
                  :class="{ active: (settingsStore.settings.theme || 'system') === opt.value }"
                  @click="saveSetting('theme', opt.value)"
                >
                  <span class="preview" :class="opt.value" aria-hidden="true">
                    <span v-for="tone in (opt.value === 'system' ? ['light', 'dark'] : [opt.value])" :key="tone" class="scene" :class="tone">
                      <span class="mini-window">
                        <i /><b /><em />
                      </span>
                    </span>
                  </span>
                  <span class="theme-label">
                    <NIcon size="15"><component :is="opt.icon" /></NIcon>
                    {{ opt.label }}
                    <NIcon v-if="settingsStore.settings.theme === opt.value" class="chosen" size="17"><CheckmarkCircle /></NIcon>
                  </span>
                </button>
              </div>
            </div>

            <div class="st-divider" />

            <div class="st-field-block">
              <div class="st-field-head">
                <span class="st-field-label">配色主题</span>
                <span class="st-field-sub">{{ activeAccentName }}</span>
              </div>
              <div class="st-accent-box">
                <div class="st-accent-swatches">
                  <button
                    v-for="item in ACCENT_PRESETS"
                    :key="item.id"
                    type="button"
                    class="st-swatch"
                    :aria-pressed="settingsStore.settings.accent === item.id"
                    :class="{ active: (settingsStore.settings.accent || 'ink') === item.id }"
                    :title="item.name"
                    :style="{ '--swatch': item.color }"
                    @click="saveSetting('accent', item.id)"
                  />
                  <label
                    class="st-swatch is-custom"
                    :class="{ active: (settingsStore.settings.accent || '').startsWith('#') }"
                    title="自定义配色"
                  >
                    <input
                      type="color"
                      :value="customAccent"
                      @change="onCustomAccent"
                    />
                  </label>
                </div>
                <span class="st-accent-desc">用于按钮、开关和选中高亮的强调色</span>
              </div>
            </div>

            <div class="st-divider" />

            <div class="st-field-block">
              <div class="st-field-label">界面布局</div>
              <div class="st-choice-grid">
                <button
                  v-for="opt in layoutOptions"
                  :key="opt.value"
                  type="button"
                  class="st-choice-card"
                  :aria-pressed="settingsStore.settings.menu_layout === opt.value"
                  :class="{ active: (settingsStore.settings.menu_layout || 'top') === opt.value }"
                  :disabled="saving"
                  @click="saveSetting('menu_layout', opt.value)"
                >
                  <span class="layout-icon" :class="opt.value" aria-hidden="true" />
                  <span class="choice-copy">
                    <span class="st-choice-title">{{ opt.title }}</span>
                    <span class="st-choice-desc">{{ opt.desc }}</span>
                  </span>
                  <NIcon v-if="settingsStore.settings.menu_layout === opt.value" class="chosen" size="17"><CheckmarkCircle /></NIcon>
                </button>
              </div>
            </div>
          </section>

          <!-- 常规与托盘 -->
          <section v-if="matchesSection('tray')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">常规与托盘</h2>

            <div class="st-toggle-list">
              <div class="st-toggle-row">
                <div class="st-toggle-info">
                  <div class="st-toggle-title">启用系统托盘</div>
                  <div class="st-toggle-desc">在菜单栏 / 任务栏显示图标，关闭窗口后可随时唤回。</div>
                </div>
                <NSwitch
                  :value="settingsStore.settings.tray_enabled"
                  :disabled="saving"
                  @update:value="(v) => saveSetting('tray_enabled', v)"
                />
              </div>

              <div class="st-toggle-row">
                <div class="st-toggle-info">
                  <div class="st-toggle-title">关闭时最小化到托盘</div>
                  <div class="st-toggle-desc">点击窗口关闭按钮时隐藏到托盘而非退出应用。</div>
                </div>
                <NSwitch
                  :value="settingsStore.settings.close_to_tray"
                  :disabled="saving || !settingsStore.settings.tray_enabled"
                  @update:value="(v) => saveSetting('close_to_tray', v)"
                />
              </div>

              <div class="st-toggle-row">
                <div class="st-toggle-info">
                  <div class="st-toggle-title">开机自启动</div>
                  <div class="st-toggle-desc">登录操作系统后自动启动 Xboard。</div>
                </div>
                <NSwitch
                  :value="settingsStore.settings.launch_at_startup"
                  :disabled="saving"
                  @update:value="(v) => saveSetting('launch_at_startup', v)"
                />
              </div>

              <div class="st-toggle-row">
                <div class="st-toggle-info">
                  <div class="st-toggle-title">新手引导</div>
                  <div class="st-toggle-desc">分步演示如何新建连接、切换工作区、使用 AI 助手与云端同步。</div>
                </div>
                <NButton size="small" secondary @click="replayOnboardingTour">
                  重新开始引导
                </NButton>
              </div>
            </div>

            <p class="st-hint">
              左键单击托盘图标恢复窗口，右键打开快捷菜单。最小化到托盘后应用仍在后台运行，可从托盘或程序坞重新打开。
            </p>
          </section>

          <!-- 数据库 -->
          <section v-if="matchesSection('database')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">数据库</h2>

            <div class="st-field-block">
              <div class="st-field-label">表与查询结果</div>
              <div class="st-toggle-list db-options">
                <div class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">显示表注释</div>
                    <div class="st-toggle-desc">在左侧表名旁显示注释，支持按注释搜索，悬停可查看完整内容。</div>
                  </div>
                  <NSwitch
                    :value="settingsStore.settings.show_table_comments"
                    :disabled="saving"
                    @update:value="(v) => saveSetting('show_table_comments', v)"
                  />
                </div>
                <div class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">显示字段类型</div>
                    <div class="st-toggle-desc">在结果表头显示字段类型，关闭后仍可悬停查看。</div>
                  </div>
                  <NSwitch v-model:value="dbPrefs.columnTypes" aria-label="显示字段类型" />
                </div>
              </div>
            </div>
            <div class="st-field-block">
              <div class="st-field-head">
                <span class="st-field-label">AI SQL 二次确认</span>
                <span class="st-field-sub">开启后，执行前弹窗确认</span>
              </div>
              <div class="st-toggle-list db-options">
                <div v-for="action in sqlConfirmActions" :key="action.key" class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">{{ action.title }}</div>
                    <div class="st-toggle-desc">{{ action.desc }}</div>
                  </div>
                  <NSwitch
                    :aria-label="action.title + '前确认'"
                    :value="settingsStore.settings[action.key]"
                    :disabled="saving"
                    @update:value="(v) => saveSetting(action.key, v)"
                  />
                </div>
              </div>
              <p class="st-hint">查询设置适用于自然语言、SQL 卡片、助手自主查询和只读重试。查询结果摘要可能发送给 AI 服务。写入设置仅适用于手动点击执行，关闭后将直接写入数据库。结构变更、多条语句和无法识别的操作仍需确认。</p>
            </div>
            <div class="st-field-block">
              <div class="st-field-label">Redis 自动执行</div>
              <div class="st-toggle-row">
                <div class="st-toggle-info">
                  <div class="st-toggle-title">Redis 只读命令</div>
                  <div class="st-toggle-desc">允许助手直接执行 GET、TTL 等读取命令，结果可能发送给 AI 服务。</div>
                </div>
                <NSwitch :value="settingsStore.settings.ai_auto_redis" :disabled="saving"
                  @update:value="(v) => saveSetting('ai_auto_redis', v)" />
              </div>
            </div>
            <div class="st-field-block">
              <div class="st-field-label">SQL 编辑器</div>
              <div class="st-toggle-list db-options">
                <div class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">编辑器字号</div>
                    <div class="st-toggle-desc">与编辑器内的缩放同步，默认 13 px。</div>
                  </div>
                  <NSelect v-model:value="dbPrefs.fontSize" :options="fontOptions" size="small" aria-label="编辑器字号" />
                </div>
                <div v-for="item in editorToggles" :key="item.key" class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">{{ item.title }}</div>
                    <div class="st-toggle-desc">{{ item.desc }}</div>
                  </div>
                  <NSwitch v-model:value="dbPrefs[item.key]" :aria-label="item.title" />
                </div>
              </div>
            </div>
            <div class="st-field-block">
              <div class="st-field-label">SQL 格式化</div>
              <div class="st-toggle-list db-options">
                <div class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">关键字大小写</div>
                    <div class="st-toggle-desc">点击「格式化」时应用，保留表名和字段名的大小写。</div>
                  </div>
                  <NSelect v-model:value="dbPrefs.keywordCase" :options="keywordOptions" size="small" aria-label="关键字大小写" />
                </div>
                <div class="st-toggle-row">
                  <div class="st-toggle-info">
                    <div class="st-toggle-title">缩进宽度</div>
                    <div class="st-toggle-desc">用于编辑器缩进和 SQL 格式化。</div>
                  </div>
                  <NSelect v-model:value="dbPrefs.indent" :options="indentOptions" size="small" aria-label="缩进宽度" />
                </div>
                <div class="db-preview">
                  <span class="st-field-sub">格式化预览</span>
                  <pre :style="{ fontSize: dbPrefs.fontSize + 'px' }">{{ sqlPreview }}</pre>
                </div>
              </div>
            </div>
          </section>

          <!-- AI 助手 -->
          <section v-if="matchesSection('ai')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">AI 助手</h2>

            <div class="st-field-block">
              <div class="st-field-head">
                <span class="st-field-label">服务商</span>
                <span class="st-field-sub">兼容 OpenAI Chat Completions 协议</span>
              </div>
              <div class="st-seg-group">
                <button
                  v-for="opt in aiProviderOptions"
                  :key="opt.value"
                  type="button"
                  class="st-seg-btn"
                  :class="{ active: aiForm.ai_provider === opt.value }"
                  :disabled="saving"
                  @click="applyAiProvider(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="st-form-grid">
              <div class="st-form-item">
                <label class="st-field-label">Base URL</label>
                <NInput
                  v-model:value="aiForm.ai_base_url"
                  placeholder="https://api.deepseek.com"
                  :disabled="saving"
                />
              </div>
              <div class="st-form-item">
                <label class="st-field-label">模型</label>
                <NInput
                  v-model:value="aiForm.ai_model"
                  placeholder="deepseek-chat"
                  :disabled="saving"
                />
              </div>
              <div class="st-form-item is-wide">
                <label class="st-field-label">API Key（选填）</label>
                <NInput
                  v-model:value="aiForm.ai_api_key"
                  type="password"
                  show-password-on="click"
                  placeholder="选填，仅保存在本机，不会上传（自建/本地模型可留空）"
                  :disabled="saving"
                />
              </div>
            </div>

            <div class="st-actions-row">
              <NButton size="small" :disabled="saving || testingAi" :loading="saving" @click="saveAiSettings">
                保存配置
              </NButton>
              <NButton size="small" type="primary" :disabled="saving" :loading="testingAi" @click="testAiConnection">
                测试连接
              </NButton>
            </div>

            <p class="st-hint">SSH 命令和接口请求仍需确认。</p>
          </section>

          <!-- 更新管理 -->
          <section v-if="matchesSection('update')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">更新管理</h2>

            <div class="st-update-card">
              <div class="st-update-left">
                <div class="st-update-logo">
                  <NIcon size="22"><FlashOutline /></NIcon>
                </div>
                <div>
                  <div class="st-update-name">{{ appInfo?.name ?? 'Xboard' }}</div>
                  <div class="st-update-ver">当前版本：v{{ appInfo?.version ?? appUpdate.current }}</div>
                </div>
              </div>
              <NButton size="small" type="primary" :loading="appUpdate.checking" @click="checkAppUpdate">
                检查更新
              </NButton>
            </div>

            <p class="st-hint">点击「检查更新」将检测最新桌面端发布版本并支持一键下载安装。</p>
          </section>

          <!-- 关于 Xboard -->
          <section v-if="matchesSection('about')" class="st-section">
            <h2 v-if="isSearching" class="st-section-heading">关于 Xboard</h2>

            <div class="st-hero">
              <div class="st-hero-logo">
                <NIcon size="26"><FlashOutline /></NIcon>
              </div>
              <div class="st-hero-body">
                <div class="st-hero-title">Xboard</div>
                <div class="st-hero-tagline">版本 v{{ appInfo?.version ?? appUpdate.current }}</div>
                <p class="st-hero-desc">
                  在一个工作台中管理数据库、连接远程服务器、调试接口和运行本地服务。
                </p>
              </div>
            </div>

            <div class="st-divider" />

            <div class="st-field-block">
              <div class="st-field-label">技术方向</div>
              <div class="st-tech-tags">
                <NTag v-for="tag in techTags" :key="tag" size="small" round class="st-tech-tag">
                  {{ tag }}
                </NTag>
              </div>
            </div>

            <details class="st-license">
              <summary>© 2026 leoTrump · 保留所有权利</summary>
              <pre>{{ licenseText }}</pre>
            </details>
            <details class="st-license">
              <summary>第三方许可声明</summary>
              <pre>{{ thirdPartyNotices }}</pre>
            </details>
          </section>
        </div>
      </main>
    </div>
  </WorkspaceLayout>
</template>

<style scoped>
.st-shell {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  background: var(--xb-bg);
}

/* 左侧菜单 */
.st-sidebar {
  width: 204px;
  flex-shrink: 0;
  border-right: 1px solid var(--xb-border);
  padding: 16px 12px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--xb-surface);
  overflow-y: auto;
}

.st-sidebar-title {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 10px 4px;
  font-size: 16px;
  font-weight: 600;
  color: var(--xb-text);
}

.st-nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.st-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  color: var(--xb-text-secondary);
  font-size: 13px;
  line-height: 1.4;
  padding: 10px 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}

.st-nav-item:hover {
  background: var(--xb-primary-soft);
  color: var(--xb-text);
}

.st-nav-item.active {
  background: var(--xb-primary-soft);
  color: var(--xb-primary);
  font-weight: 600;
}

/* 右侧内容区 */
.st-main {
  background: var(--xb-surface-inset);
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 22px 32px 36px;
}

.st-container {
  max-width: 888px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.st-search-wrap {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.st-search-wrap h1 { margin: 0; font-size: 21px; font-weight: 650; color: var(--xb-text); }
.st-search-input { width: min(46%, 270px);
}

.st-search-input :deep(.n-input) {
  border-radius: 10px;
}

.st-search-ico {
  color: var(--xb-text-muted);
}

.st-empty {
  padding: 40px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--xb-text-muted);
  border: 1px dashed var(--xb-border);
  border-radius: 10px;
}

.st-section {
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  border-radius: 15px;
  padding: 22px;
  box-shadow: 0 2px 6px #00000004;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.st-section-heading {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--xb-text);
  padding-bottom: 6px;
  border-bottom: 1px solid var(--xb-border-soft);
}

.st-divider {
  height: 1px;
  background: var(--xb-border-soft);
}

.st-field-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.st-field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.st-field-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--xb-text);
}

.st-field-sub {
  font-size: 12px;
  color: var(--xb-text-muted);
}

/* 主题缩略图 */
.theme-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.theme-card {
  color: var(--xb-text);
  background: var(--xb-surface);
  border: 1px solid var(--xb-border);
  border-radius: 11px;
  overflow: hidden;
  padding: 4px;
  cursor: pointer;
}
.theme-card:hover { border-color: var(--xb-primary-border); }
.theme-card.active { border-color: var(--xb-primary); box-shadow: 0 0 0 1px var(--xb-primary-border); }
.theme-label { display: flex; align-items: center; gap: 7px; padding: 10px 8px 6px; font-size: 13px; }
.chosen { margin-left: auto; flex: none; color: var(--xb-primary); }
.preview { position: relative; display: block; height: 105px; border-radius: 8px; overflow: hidden; }
.scene {
  --paper: #fff;
  --line: #e0e5ea;
  --panel: #f6f8fa;
  position: absolute;
  inset: 0;
  background: linear-gradient(130deg,#eef1f5,#dce2eb);
}
.scene.dark {
  --paper: #202226;
  --line: #43474e;
  --panel: #2a2d32;
  background: linear-gradient(130deg,#373c44,#181a1e);
}
.system .scene.dark { clip-path: polygon(57% 0, 100% 0, 100% 100%, 43% 100%); }
.mini-window {
  position: absolute;
  inset: 16% 14% -9px;
  background: var(--paper);
  border-radius: 7px;
  box-shadow: 0 3px 15px #10151d24;
}
.mini-window::before {
  content: '';
  position: absolute;
  left: 8px;
  top: 7px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #ff7268;
  box-shadow: 7px 0 #ffbc47, 14px 0 #39c66a;
}
.mini-window i { position: absolute; inset: 17px 70% 0 0; background: var(--panel); }
.mini-window i::after {
  content: '';
  position: absolute;
  inset: 8px 13% auto;
  height: 7px;
  background: var(--xb-primary);
  border-radius: 3px;
  box-shadow: 0 14px var(--line), 0 28px var(--line);
}
.mini-window b { position: absolute; inset: 26px 38% auto 37%; height: 5px; background: var(--line); border-radius: 3px; }
.mini-window em { position: absolute; inset: 41px 8% auto 37%; height: 28px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; }
.mini-window em::after { content: ''; position: absolute; inset: 8px 13% auto 11%; height: 3px; border-radius: 3px; background: var(--line); box-shadow: 0 7px var(--line); }

/* 分段按钮组 */
.st-seg-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 9px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface-inset);
  width: fit-content;
}

.st-seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--xb-text-secondary);
  font-size: 12.5px;
  padding: 6px 13px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.st-seg-btn:hover:not(:disabled) {
  color: var(--xb-text);
}

.st-seg-btn.active {
  background: var(--xb-surface);
  color: var(--xb-text);
  font-weight: 500;
  border-color: var(--xb-border);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

.st-seg-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 配色主题 */
.st-accent-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
}

.st-accent-swatches {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.st-swatch {
  position: relative;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid transparent;
  background: var(--swatch);
  cursor: pointer;
  padding: 0;
  transition: transform 0.14s ease, box-shadow 0.14s ease;
}

.st-swatch:hover {
  transform: scale(1.1);
}

.st-swatch.active {
  box-shadow: 0 0 0 2px var(--xb-surface), 0 0 0 4px var(--swatch, var(--xb-primary));
}

.st-swatch.is-custom {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ec4899, #ef4444);
  overflow: hidden;
}

.st-swatch.is-custom input {
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}

.st-accent-desc {
  font-size: 12px;
  color: var(--xb-text-muted);
}

/* 双列选项卡片（仿现代分隔 / 经典紧凑） */
.st-choice-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.layout-icon {
  width: 54px;
  height: 38px;
  flex: none;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
  border-radius: 6px;
  padding: 4px;
  display: flex;
  gap: 3px;
}
.layout-icon.top { flex-direction: column; }
.layout-icon::before, .layout-icon::after { content: ''; border-radius: 2px; }
.layout-icon::before { flex: 0 0 24%; background: var(--xb-text-muted); }
.active .layout-icon::before { background: var(--xb-primary); }
.layout-icon::after { flex: 1; background: var(--xb-border-soft); }
.choice-copy { display: grid; gap: 3px; }
.st-choice-card {
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.st-choice-card:hover:not(:disabled) {
  border-color: var(--xb-primary-border);
}

.st-choice-card.active {
  background: var(--xb-primary-soft);
  border-color: var(--xb-primary);
  box-shadow: 0 0 0 1px var(--xb-primary-border);
}

.st-choice-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--xb-text);
}

.st-choice-desc {
  font-size: 12px;
  line-height: 1.45;
  color: var(--xb-text-secondary);
}

/* 边框开关列表 */
.st-toggle-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.st-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
}

.db-options {
  gap: 0;
  border: 1px solid var(--xb-border);
  border-radius: 10px;
  overflow: hidden;
}
.db-options .st-toggle-row {
  border: none;
  border-radius: 0;
}
.db-options > * + * {
  box-shadow: inset 0 1px var(--xb-border-soft);
}
.db-options .n-select {
  flex: 0 0 146px;
  width: 146px;
}
.db-preview {
  padding: 12px 16px;
  background: var(--xb-bg);
}
.db-preview pre {
  overflow: auto;
  margin: 6px 0 0;
  font-family: 'Cascadia Code', Consolas, monospace;
  color: var(--xb-text);
  line-height: 1.6;
}
.st-toggle-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.st-toggle-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--xb-text);
}

.st-toggle-desc {
  font-size: 12px;
  line-height: 1.45;
  color: var(--xb-text-muted);
}

.st-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--xb-text-muted);
}

/* AI 表单 */
.st-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 14px;
}

.st-form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.st-form-item.is-wide {
  grid-column: 1 / -1;
}

.st-actions-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 更新管理 */
.st-update-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
  border-radius: 10px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
}

.st-update-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.st-update-logo {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--xb-primary);
  color: var(--xb-on-primary);
}

.st-update-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--xb-text);
}

.st-update-ver {
  font-size: 12px;
  color: var(--xb-text-muted);
  margin-top: 2px;
}

/* 关于 Xboard */
.st-hero {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 10px;
  border: 1px solid var(--xb-border);
  background: var(--xb-surface);
}

.st-hero-logo {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--xb-primary);
  color: var(--xb-on-primary);
}

.st-hero-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--xb-text);
}

.st-hero-tagline {
  font-size: 12.5px;
  color: var(--xb-text-secondary);
  margin-top: 2px;
}

.st-hero-desc {
  margin: 8px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--xb-text-muted);
}

.st-tech-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.st-license summary {
  cursor: pointer;
  color: var(--xb-text-muted);
}

.st-license pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.6;
}

@media (max-width: 780px) {
  .st-shell {
    flex-direction: column;
  }

  .st-sidebar {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid var(--xb-border);
    padding: 10px 12px;
  }

  .st-nav {
    flex-direction: row;
    overflow-x: auto;
  }

  .st-nav-item {
    width: auto;
    white-space: nowrap;
  }

  .st-main {
    padding: 16px;
  }

  .st-choice-grid,
  .st-form-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 590px) {
  .theme-grid { grid-template-columns: 1fr; gap: 6px; }
  .theme-card { display: flex; align-items: center; }
  .preview { width: 74px; height: 46px; }
  .mini-window { transform: scale(.5); transform-origin: top left; width: 150%; height: 200%; }
  .theme-label { flex: 1; }
  .st-section { padding: 14px; }
}
</style>
