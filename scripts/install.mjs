import {
  mkdirSync,
  cpSync,
  existsSync,
  readFileSync,
  chmodSync,
  mkdtempSync,
  symlinkSync,
  lstatSync,
  readlinkSync,
  renameSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { displayName, pluginId } from '../core/identity.js'

const src = fileURLToPath(new URL('../', import.meta.url))
const cli = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const data = join(homedir(), '.dsh-pro')
const runtimes = join(data, 'runtime')
const legacyId = 'dsh-pro'
const spec = JSON.parse(readFileSync(join(src, 'package.json')))
const profile = join(homedir(), '.dsh/profiles/desktop/package.json')
if (!existsSync(cli) || !existsSync(profile)) throw Error('需要已初始化的 DeepSeek Harness 桌面版。')
if (process.env.DSH_HOME || process.env.DSH_PRO_DIR) throw Error('请在默认 DSH 环境中安装。')
if (spec.name !== pluginId) throw Error('插件名称与清单不一致。')
const readProfile = () => JSON.parse(readFileSync(profile))
const before = readProfile()
const legacy = before.dependencies?.[legacyId]
for (const id of [pluginId, legacyId]) {
  const link = before.dependencies?.[id]
  if ((link || before.dsh.profile.bundles.includes(id)) && !link?.startsWith('link:' + runtimes + '/')) {
    throw Error(`已有其他来源的插件 ${id}，请先核对后再安装。`)
  }
}
process.chdir(src)
await import('../build.js')
mkdirSync(runtimes, { recursive: true, mode: 0o700 })
const stage = mkdtempSync(join(runtimes, spec.version + '-'))
for (const item of ['package.json', ...spec.files, 'node_modules/playwright-core']) {
  cpSync(join(src, item), join(stage, item), { recursive: true })
}
const bin = join(stage, 'bin/ph.js')
chmodSync(bin, 0o755)
execFileSync(process.execPath, [bin, '--help'], { stdio: 'ignore' })
const plugin = (...args) => execFileSync(cli, ['plugin', '--profile', 'desktop', ...args], {
  stdio: 'inherit',
  timeout: 55000,
  env: { ...process.env, CI: '1', NO_UPDATE_NOTIFIER: '1' },
})
const target = 'link:' + stage
const installed = (p) => p.dependencies?.[pluginId] === target && p.dsh.profile.bundles.includes(pluginId)
plugin('add', target)
if (!installed(readProfile())) throw Error('新插件未注册成功，已保留旧插件。')
if (legacy) {
  try {
    plugin('remove', legacyId)
  } catch (error) {
    // If the old registration is still active, do not leave a second scheduler enabled.
    const current = readProfile()
    if (!before.dependencies?.[pluginId] && current.dependencies?.[legacyId] === legacy && installed(current)) {
      try { plugin('remove', pluginId) }
      catch (rollback) { throw new AggregateError([error, rollback], '移除旧插件和撤回本次安装均失败，请核对桌面插件配置。') }
    }
    throw error
  }
}
const current = readProfile()
const bundles = current.dsh.profile.bundles
if (
  !installed(current) || current.dependencies?.[legacyId] || bundles.includes(legacyId) ||
  !before.dsh.profile.bundles.every((id) => id === legacyId || bundles.includes(id))
)
  throw Error('请核对 Desktop 配置。')
const local = join(homedir(), '.local/bin')
mkdirSync(local, { recursive: true })
const alias = join(local, 'ph')
const stat = lstatSync(alias, { throwIfNoEntry: false })
if (!stat || (stat.isSymbolicLink() && readlinkSync(alias).startsWith(runtimes + '/'))) {
  const tmp = alias + '.' + pluginId + '-' + process.pid
  symlinkSync(bin, tmp)
  renameSync(tmp, alias)
  console.log('CLI: ' + alias)
} else console.log('保留原有 ph 命令。可直接使用 ' + bin)
console.log(`「${displayName}」已安装。重启 DeepSeek Harness 后可从侧栏打开。`)
