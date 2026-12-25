import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// 只替换应用自身的版本字段，保留依赖版本、缩进和换行风格。
export function syncVersion(root, version, dry = false) {
  const changes = []
  const rootVersion = /^(  "version":\s*")[^"]+"/m
  const files = [
    ['package.json', rootVersion],
    ['package-lock.json', rootVersion, /("packages":\s*\{\s*"":\s*\{[^{}]*?"version":\s*")[^"]+"/],
    ['src-tauri/tauri.conf.json', rootVersion],
    ['src-tauri/Cargo.toml', /(^\[package\]\s*name = "x-board"\s*version = ")[^"]+"/m],
    ['src-tauri/Cargo.lock', /(^\[\[package\]\]\s*name = "x-board"\s*version = ")[^"]+"/m],
    ['README.md', /^(Current version: `)[^`]+`/m],
    ['README.zh-CN.md', /^(当前版本：`)[^`]+`/m],
  ]
  for (const [file, ...patterns] of files) {
    const path = join(root, file)
    const original = readFileSync(path, 'utf8')
    if (/^<<<<<<< /m.test(original)) throw new Error(`${file} 存在未解决的合并冲突`)
    let updated = original
    for (const pattern of patterns) {
      if (!pattern.test(updated)) throw new Error(`找不到 ${file} 的版本字段`)
      updated = updated.replace(pattern, (field, prefix) => prefix + version + field.at(-1))
    }
    if (file.endsWith('.md')) {
      updated = updated.replace(/(badge\/version-)\d+\.\d+\.\d+(?=-informational\.svg)/, (_, prefix) => prefix + version)
    }
    if (file.endsWith('.json')) JSON.parse(updated)
    if (updated !== original) changes.push({ path, file, original, updated })
  }
  const written = []
  try {
    for (const change of changes) {
      console.log(dry ? '将更新' : '同步版本', change.file)
      if (!dry) {
        written.push(change)
        writeFileSync(change.path, change.updated)
      }
    }
  } catch (error) {
    for (const change of written.reverse()) writeFileSync(change.path, change.original)
    throw error
  }
}
