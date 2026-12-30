import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'

const home = homedir()
// Keep the existing database and worktree paths across the package rename.
export const data = resolve(process.env.DSH_PRO_DIR || join(home, '.dsh-pro'))
export const searchPath = [
  join(home, '.local/bin'),
  join(home, '.volta/bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
  process.env.PATH,
].join(':')
export function which(name) {
  return (
    searchPath
      .split(':')
      .map((p) => join(p, name))
      .find((p) => existsSync(p)) || name
  )
}
export function check(pass, message) {
  if (!pass) throw new Error(message)
}
export function field(value, name = '内容', limit = 5000) {
  check(
    typeof value === 'string' && value.trim() && !value.includes('\0') && value.length <= limit,
    '请填写' + name + '（最多 ' + limit + ' 字）',
  )
  return value.trim()
}
export async function run(tool, args, cwd, options = {}) {
  try {
    const r = await promisify(execFile)(which(tool), args, {
      cwd,
      timeout: 30000,
      maxBuffer: 16 * 1024 * 1024,
      ...options,
      env: {
        ...process.env,
        ...options.env,
        PATH: searchPath,
        GH_PROMPT_DISABLED: '1',
        GH_NO_UPDATE_NOTIFIER: '1',
        GH_HOST: 'github.com',
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '/usr/bin/false',
        GIT_EDITOR: 'true',
        LC_ALL: 'C',
      },
    })
    return r.stdout
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('未找到 ' + tool + '，请检查本机安装与路径。')
    if (err.killed) throw new Error(tool + ' 操作超时，请核对网络和授权。')
    const msg = String(err.stderr || err.code || '操作未成功')
      .replace(/https:\/\/\S+@/g, 'https://')
      .slice(0, 420)
    throw new Error(msg)
  }
}
export const now = () => new Date().toISOString()
export const id = () => crypto.randomUUID()
export function jsonOf(s) {
  const text = s
    .trim()
    .replace(/^```(?:json)?\s*/, '')
    .replace(/\s*```$/, '')
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('模型未返回有效的结构化结果，请重试。')
  }
}
