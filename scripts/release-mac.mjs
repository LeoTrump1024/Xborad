#!/usr/bin/env node
/**
 * Xboard macOS 一键构建、Developer ID 签名、Apple 公证、装订票据与 Gatekeeper 校验脚本。
 *
 * 凭证安全说明：
 *   脚本不包含任何 Apple ID 密码。推荐首次运行时执行一次：
 *     xcrun notarytool store-credentials "xboard-notary" \
 *       --apple-id "<你的 Apple ID>" \
 *       --team-id "<你的 Team ID>" \
 *       --password "<App 专用密码>"
 *   之后即可免密一键运行：
 *     npm run release:mac                # 使用当前版本，打包 arm64 + x64
 *     npm run release:mac -- 2.4.0       # 升级版本号到 2.4.0 并打包双架构
 *     npm run release:mac -- --arch arm64
 *     npm run release:mac -- --arch x64
 */

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { syncVersion } from './desktop-version.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const DEFAULT_SIGNING_IDENTITY = process.env.APPLE_SIGNING_IDENTITY?.trim()
const DEFAULT_NOTARY_PROFILE = process.env.NOTARY_PROFILE || 'xboard-notary'
const DEFAULT_TEAM_ID = process.env.APPLE_TEAM_ID

const ARCH_TARGETS = {
  arm64: {
    key: 'arm64',
    label: 'Apple Silicon (arm64)',
    rustTarget: 'aarch64-apple-darwin',
    expectedMachO: 'arm64',
    dmgName: (v) => `Xboard_${v}_aarch64.dmg`,
    targetSubdir: () => path.join('src-tauri', 'target', 'aarch64-apple-darwin', 'release'),
    tauriTargetArgs: ['--target', 'aarch64-apple-darwin'],
  },
  x64: {
    key: 'x64',
    label: 'Intel (x86_64)',
    rustTarget: 'x86_64-apple-darwin',
    expectedMachO: 'x86_64',
    dmgName: (v) => `Xboard_${v}_x64.dmg`,
    targetSubdir: () => path.join('src-tauri', 'target', 'x86_64-apple-darwin', 'release'),
    tauriTargetArgs: ['--target', 'x86_64-apple-darwin'],
  },
}

function log(msg = '') {
  console.log(msg)
}

function step(title) {
  console.log(`\n\x1b[36m==>\x1b[0m \x1b[1m${title}\x1b[0m`)
}

function ok(msg) {
  console.log(`\x1b[32m✓\x1b[0m ${msg}`)
}

function warn(msg) {
  console.log(`\x1b[33m!\x1b[0m ${msg}`)
}

function fail(msg) {
  console.error(`\x1b[31m✗ ${msg}\x1b[0m`)
  process.exit(1)
}

function printHelp() {
  log(`Xboard macOS 一键打包 / 签名 / 公证 / 装订票据脚本

用法:
  npm run release:mac -- [版本号] [选项]
  node scripts/release-mac.mjs [版本号] [选项]

示例:
  npm run release:mac                        使用当前版本号构建 arm64 + x64 双架构并公证
  npm run release:mac -- 2.4.0               自动升版本至 2.4.0 并打包签名公证双架构
  npm run release:mac -- --arch arm64        仅构建 Apple Silicon (M 芯片) 版本
  npm run release:mac -- --arch x64          仅构建 Intel (x86_64) 版本
  npm run release:mac -- --pull 2.4.0        先 git pull 再升版本并打包公证
  npm run release:mac -- --dry-run           仅执行环境、证书与公证凭证检查，不实际构建

选项:
  -v, --version <X.Y.Z>   指定发布版本号（同步更新 package.json / tauri.conf.json / Cargo.toml / README.md / README.zh-CN.md）
  -a, --arch <type>       目标架构: all | arm64 | x64（默认: all）
  --pull                  构建前执行 git pull
  --skip-checks           跳过前置 npm run typecheck 检查
  --skip-notary           仅构建与签名，跳过 Apple 公证与装订票据
  --open                  完成后在 Finder 打开产物输出目录
  --dry-run               仅检测环境与配置，不执行编译和公证
  -h, --help              显示此帮助信息

环境变量（可选，均有默认值）:
  APPLE_SIGNING_IDENTITY  Developer ID Application 签名身份
  NOTARY_PROFILE          notarytool 钥匙串配置名（默认: xboard-notary）
  APPLE_ID                若未配置钥匙串 profile，可改用 APPLE_ID + APPLE_APP_PASSWORD + APPLE_TEAM_ID
  APPLE_APP_PASSWORD      Apple App 专用密码（不推荐写死，建议用 notarytool store-credentials）
  APPLE_TEAM_ID           Apple Team ID
`)
}

function parseArgs(argv) {
  const opts = {
    version: null,
    arch: 'all',
    pull: false,
    skipChecks: false,
    skipNotary: false,
    openDir: false,
    dryRun: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      printHelp()
      process.exit(0)
    } else if (arg === '-v' || arg === '--version') {
      opts.version = argv[++i]
      if (!opts.version) fail('缺少版本号参数，例如 --version 2.4.0')
    } else if (arg === '-a' || arg === '--arch') {
      opts.arch = (argv[++i] || '').toLowerCase()
    } else if (arg === '--pull') {
      opts.pull = true
    } else if (arg === '--skip-checks') {
      opts.skipChecks = true
    } else if (arg === '--skip-notary') {
      opts.skipNotary = true
    } else if (arg === '--open') {
      opts.openDir = true
    } else if (arg === '--dry-run') {
      opts.dryRun = true
    } else if (!arg.startsWith('-') && !opts.version) {
      opts.version = arg
    } else {
      fail(`未知参数: ${arg}（运行 --help 查看用法）`)
    }
  }

  if (opts.version && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(opts.version)) {
    fail(`版本号格式无效: ${opts.version}（应类似 2.4.0）`)
  }
  if (!['all', 'arm64', 'x64'].includes(opts.arch)) {
    fail(`不支持的 --arch 参数: ${opts.arch}（可选: all | arm64 | x64）`)
  }
  return opts
}

function runCapture(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    ...options,
  })
  return {
    status: res.status ?? 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error,
  }
}

function runStreaming(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: ['inherit', 'pipe', 'pipe'],
      ...options,
    })
    let combined = ''
    child.stdout.on('data', (chunk) => {
      const s = chunk.toString()
      combined += s
      process.stdout.write(s)
    })
    child.stderr.on('data', (chunk) => {
      const s = chunk.toString()
      combined += s
      process.stderr.write(s)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      resolve({ status: code ?? 1, output: combined })
    })
  })
}

function readCurrentVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  return pkg.version
}

function resolveNotaryAuthArgs() {
  // 1. 优先尝试钥匙串 profile（安全且免密码参数）
  const probe = runCapture('xcrun', [
    'notarytool',
    'history',
    '--keychain-profile',
    DEFAULT_NOTARY_PROFILE,
    '--output-format',
    'json',
  ])
  if (probe.status === 0) {
    ok(`已就绪 Apple 公证钥匙串配置: ${DEFAULT_NOTARY_PROFILE}`)
    return {
      mode: `keychain-profile:${DEFAULT_NOTARY_PROFILE}`,
      args: ['--keychain-profile', DEFAULT_NOTARY_PROFILE],
    }
  }

  // 2. 回退到环境变量
  const appleId = process.env.APPLE_ID
  const password = process.env.APPLE_APP_PASSWORD || process.env.APPLE_PASSWORD
  const teamId = DEFAULT_TEAM_ID
  if (appleId && password && teamId) {
    ok(`已就绪 Apple 公证环境变量 (${appleId} / Team ${teamId})`)
    return {
      mode: `env:${appleId}`,
      args: ['--apple-id', appleId, '--password', password, '--team-id', teamId],
    }
  }

  fail(
    `未检测到有效的 Apple 公证凭证。\n` +
      `请先在本机执行一次（凭证安全保存在 macOS 钥匙串中，不写入代码库）：\n` +
      `  xcrun notarytool store-credentials "${DEFAULT_NOTARY_PROFILE}" \\\n` +
      `    --apple-id "<你的 Apple ID>" \\\n` +
      `    --team-id "${DEFAULT_TEAM_ID || '<Team ID>'}" \\\n` +
      `    --password "<App 专用密码>"\n` +
      `或者在运行时提供 APPLE_ID / APPLE_APP_PASSWORD / APPLE_TEAM_ID 环境变量。`,
  )
}

function checkEnvironment(targets, opts) {
  step('检查本机打包与签名环境')
  if (process.platform !== 'darwin') {
    fail('此脚本仅支持在 macOS 上运行')
  }

  if (!DEFAULT_SIGNING_IDENTITY) fail('请通过 APPLE_SIGNING_IDENTITY 指定签名证书。')
  // 检查签名证书
  const ids = runCapture('security', ['find-identity', '-v', '-p', 'codesigning'])
  if (ids.status !== 0 || !ids.stdout.includes(DEFAULT_SIGNING_IDENTITY)) {
    fail(
      `钥匙串中未找到签名证书:\n  ${DEFAULT_SIGNING_IDENTITY}\n` +
        `可用证书:\n${ids.stdout || '(无)'}\n` +
        `可通过环境变量 APPLE_SIGNING_IDENTITY 指定其他证书。`,
    )
  }
  ok(`签名证书可用: ${DEFAULT_SIGNING_IDENTITY}`)

  // 检查 Rust target
  const installedTargets = runCapture('rustup', ['target', 'list', '--installed'])
  if (installedTargets.status !== 0) {
    fail(`无法执行 rustup: ${installedTargets.stderr}`)
  }
  for (const t of targets) {
    if (!installedTargets.stdout.includes(t.rustTarget)) {
      if (opts.dryRun) {
        warn(`尚未安装 Rust target: ${t.rustTarget}（正式运行时将自动安装）`)
      } else {
        warn(`未检测到 Rust target ${t.rustTarget}，正在自动安装...`)
        const add = runCapture('rustup', ['target', 'add', t.rustTarget], { stdio: 'inherit' })
        if (add.status !== 0) fail(`安装 Rust target ${t.rustTarget} 失败`)
        ok(`已安装 Rust target: ${t.rustTarget}`)
      }
    } else {
      ok(`Rust target 已安装: ${t.rustTarget}`)
    }
  }

  // 检查公证凭证
  if (opts.skipNotary) {
    warn('已指定 --skip-notary，将跳过 Apple 公证与装订票据')
    return null
  }
  return resolveNotaryAuthArgs()
}

function sha256File(filePath) {
  const hash = createHash('sha256')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('hex')
}

function formatSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

async function buildAndSignTarget(target, version) {
  step(`构建并签名 ${target.label} (v${version})`)
  const env = {
    ...process.env,
    APPLE_SIGNING_IDENTITY: DEFAULT_SIGNING_IDENTITY,
    CI: 'true',
  }
  const npmCmd = 'npm'
  const args = ['run', 'tauri', 'build', '--', ...target.tauriTargetArgs, '--bundles', 'app,dmg']

  const maxAttempts = 3
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await runStreaming(npmCmd, args, { env })
    if (res.status === 0) {
      break
    }
    const isTimestampGlitch = /timestamp service is not available/i.test(res.output)
    if (isTimestampGlitch && attempt < maxAttempts) {
      warn(`连接 Apple 时间戳服务波动，5 秒后自动重试 (${attempt}/${maxAttempts - 1})...`)
      await new Promise((r) => setTimeout(r, 5000))
      continue
    }
    fail(`${target.label} 构建或签名失败（退出码 ${res.status}）`)
  }

  const baseDir = path.join(ROOT, target.targetSubdir())
  const appPath = path.join(baseDir, 'bundle', 'macos', 'Xboard.app')
  const binPath = path.join(appPath, 'Contents', 'MacOS', 'x-board')
  const dmgPath = path.join(baseDir, 'bundle', 'dmg', target.dmgName(version))

  if (!fs.existsSync(dmgPath)) {
    fail(`未找到预期 DMG 产物: ${dmgPath}`)
  }

  // 校验 Mach-O 架构
  const fileOut = runCapture('file', [binPath])
  if (fileOut.status !== 0 || !fileOut.stdout.includes(target.expectedMachO)) {
    fail(`二进制架构校验异常 (${binPath}): ${fileOut.stdout.trim()}`)
  }
  ok(`二进制架构验证通过: ${fileOut.stdout.trim()}`)

  return { appPath, dmgPath }
}

async function notarizeAndStaple(target, dmgPath, notaryAuth) {
  step(`提交 Apple 公证并装订票据: ${path.basename(dmgPath)}`)

  const submitRes = await runStreaming('xcrun', [
    'notarytool',
    'submit',
    dmgPath,
    ...notaryAuth.args,
    '--wait',
    '--output-format',
    'json',
  ])

  let parsed = null
  const jsonMatch = submitRes.output.match(/\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0])
    } catch {
      /* ignore parse fallback */
    }
  }

  const submissionId = parsed?.id || 'unknown'
  const status = parsed?.status || (submitRes.status === 0 ? 'Accepted' : 'Failed')

  if (submitRes.status !== 0 || status !== 'Accepted') {
    if (submissionId && submissionId !== 'unknown') {
      warn(`公证未通过 (${status})，正在拉取详细日志 (ID: ${submissionId})...`)
      const logRes = runCapture('xcrun', ['notarytool', 'log', submissionId, ...notaryAuth.args])
      if (logRes.stdout) console.error(logRes.stdout)
    }
    fail(`${target.label} Apple 公证失败 (status=${status}, id=${submissionId})`)
  }
  ok(`Apple 公证通过 (Submission ID: ${submissionId})`)

  // 装订公证票据
  const staple = runCapture('xcrun', ['stapler', 'staple', dmgPath])
  if (staple.status !== 0) {
    fail(`装订票据失败: ${staple.stderr || staple.stdout}`)
  }
  ok('已装订公证票据 (stapler staple)')

  // 验证票据
  const validate = runCapture('xcrun', ['stapler', 'validate', dmgPath])
  if (validate.status !== 0) {
    fail(`票据验证失败: ${validate.stderr || validate.stdout}`)
  }
  ok('公证票据校验通过 (stapler validate)')

  // Gatekeeper 评估
  const spctl = runCapture('spctl', [
    '-a',
    '-t',
    'open',
    '--context',
    'context:primary-signature',
    '-v',
    dmgPath,
  ])
  if (spctl.status !== 0) {
    fail(`Gatekeeper 校验未通过: ${spctl.stderr || spctl.stdout}`)
  }
  const spctlSummary = `${spctl.stdout}${spctl.stderr}`.trim().replace(/\s+/g, ' ')
  ok(`Gatekeeper 校验通过: ${spctlSummary}`)

  return { submissionId, gatekeeper: spctlSummary }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const startedAt = Date.now()

  if (opts.pull) {
    step('拉取最新代码 (git pull)')
    const pull = runCapture('git', ['pull'], { stdio: 'inherit' })
    if (pull.status !== 0) fail('git pull 失败，请先解决本地改动或冲突')
  }

  const targets =
    opts.arch === 'all' ? [ARCH_TARGETS.arm64, ARCH_TARGETS.x64] : [ARCH_TARGETS[opts.arch]]

  const notaryAuth = checkEnvironment(targets, opts)

  const version = opts.version || readCurrentVersion()
  syncVersion(ROOT, version, opts.dryRun)
  ok(`当前发布版本号: v${version}`)

  if (opts.dryRun) {
    step('Dry-run 检查完成')
    ok(`所有前置环境、证书${opts.skipNotary ? '' : '与 Apple 公证凭证'}均已就绪，可正式执行打包！`)
    return
  }

  if (!opts.skipChecks) {
    step('运行前端 TypeScript 类型检查 (npm run typecheck)')
    const tc = await runStreaming('npm', ['run', 'typecheck'])
    if (tc.status !== 0) fail('前端类型检查失败，已中止打包')
    ok('前端类型检查通过')
  }

  const releaseOutDir = path.join(ROOT, 'src-tauri', 'target', 'mac-release', `v${version}`)
  fs.mkdirSync(releaseOutDir, { recursive: true })

  const results = []
  for (const target of targets) {
    const { appPath, dmgPath } = await buildAndSignTarget(target, version)

    let notaryInfo = { submissionId: '已跳过', gatekeeper: '未公证' }
    if (!opts.skipNotary) {
      notaryInfo = await notarizeAndStaple(target, dmgPath, notaryAuth)
    }

    const stat = fs.statSync(dmgPath)
    const sha256 = sha256File(dmgPath)

    // 汇总复制到统一目录，方便一次性取用
    const copiedDmg = path.join(releaseOutDir, path.basename(dmgPath))
    fs.copyFileSync(dmgPath, copiedDmg)

    results.push({
      arch: target.label,
      dmgName: path.basename(dmgPath),
      dmgPath,
      copiedDmg,
      appPath,
      size: formatSize(stat.size),
      sha256,
      ...notaryInfo,
    })
  }

  // 写出校验和与发布摘要文件
  const checksumText = results.map((r) => `${r.sha256}  ${r.dmgName}`).join('\n') + '\n'
  fs.writeFileSync(path.join(releaseOutDir, 'SHA256SUMS.txt'), checksumText, 'utf8')

  const elapsedSec = Math.round((Date.now() - startedAt) / 1000)
  const summaryLines = [
    `Xboard v${version} macOS 发布汇总 (耗时 ${elapsedSec}s)`,
    `汇总目录: ${releaseOutDir}`,
    '',
    ...results.map(
      (r) =>
        `[${r.arch}]\n` +
        `  DMG: ${r.copiedDmg}\n` +
        `  大小: ${r.size}\n` +
        `  SHA-256: ${r.sha256}\n` +
        `  公证 ID: ${r.submissionId}\n` +
        `  Gatekeeper: ${r.gatekeeper}`,
    ),
    '',
  ]
  fs.writeFileSync(path.join(releaseOutDir, 'RELEASE_SUMMARY.txt'), summaryLines.join('\n'), 'utf8')

  step(`全部完成！总耗时 ${elapsedSec} 秒`)
  log(summaryLines.join('\n'))

  if (opts.openDir) {
    runCapture('open', [releaseOutDir])
  }
}

main().catch((err) => {
  fail(err?.stack || String(err))
})
