import { existsSync, mkdirSync, readdirSync, realpathSync, lstatSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { run, which, data, check, field } from './system.js'
import { parseRepo } from './github.js'
import { displayName, pluginId } from './identity.js'

const opts = [
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'commit.gpgSign=false',
  '-c',
  'tag.gpgSign=false',
  '-c',
  'protocol.file.allow=never',
  '-c',
  'user.name=' + displayName,
  '-c',
  `user.email=${pluginId}@localhost`,
  '-c',
  'core.fsmonitor=false',
]
export const git = async (dir, ...args) => (await run('git', [...opts, ...args], dir)).trimEnd()
export const head = (dir) => git(dir, 'rev-parse', '--verify', 'HEAD')
export const root = (p) => join(data, 'projects', p.id)
export function issueOf(subject) {
  const hit = subject.match(/^(feat|fix): (\S.*) \(#([1-9]\d*)\)$/u)
  return hit && !/#\d/.test(hit[2]) ? { kind: hit[1] === 'fix' ? 'bug' : 'feature', n: Number(hit[3]) } : null
}
export function subject(issue, title) {
  const s = field(title, '提交摘要', 140)
  check(
    !/[\n\r]|(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:[\w.-]+\/[\w.-]+)?#\d|#\d/i.test(s),
    '摘要中不要重复编号或包含关单关键词。',
  )
  return `${issue.kind === 'bug' ? 'fix' : 'feat'}: ${s} (#${issue.n})`
}
export async function openRepo(p, local, boundCwd) {
  const path = local ? resolve(local.replace(/^~\//, homedir() + '/')) : boundCwd || join(root(p), 'checkout')
  const target = statSync(path, { throwIfNoEntry: false })
  check(!target || target.isDirectory(), '所选路径不是文件夹，请重新选择。')
  if (boundCwd && local) {
    check(target && realpathSync(path) === boundCwd, '该项目已绑定到 ' + boundCwd + '，请使用原目录。')
  }
  if (!existsSync(join(path, '.git'))) {
    check(
      !target || readdirSync(path).length === 0,
      '此文件夹已有内容且不是 Git 仓库，请选择空文件夹或该项目已有的仓库目录。',
    )
    check(!boundCwd, '已绑定的本地仓库不存在，请先恢复原仓库：' + boundCwd)
    mkdirSync(root(p), { recursive: true, mode: 0o700 })
    await run(
      'git',
      [
        ...opts,
        '-c',
        'credential.helper=',
        '-c',
        'credential.helper=!' + which('gh') + ' auth git-credential',
        'clone',
        '--',
        p.url + '.git',
        path,
      ],
      root(p),
      { timeout: 180000 },
    )
  }
  const cwd = realpathSync(path)
  await validate({ ...p, cwd })
  return cwd
}
export async function validate(p) {
  const origin = await git(p.cwd, 'remote', 'get-url', 'origin')
  check(parseRepo(origin).toLowerCase() === p.name.toLowerCase(), '本地 origin 与绑定的 GitHub 仓库不一致。')
}
export async function startBranch(p, v) {
  let base
  try {
    base = await head(p.cwd)
  } catch {
    check(!(await git(p.cwd, 'show-ref', '--head').catch(() => '')), '请先切换到有效分支。')
    check(!(await git(p.cwd, 'status', '--porcelain')), '空仓库包含未提交文件，请先自行提交。')
    await git(p.cwd, 'commit', '--allow-empty', '-m', 'chore: 初始化项目基线')
    base = await head(p.cwd)
  }
  const branch = await git(p.cwd, 'branch', '--show-current')
  check(branch === p.branch, '请在本地仓库切换至默认分支 ' + p.branch + '，再开始里程碑。')
  const dir = join(root(p), 'trees', v.id, 'candidate')
  mkdirSync(dirname(dir), { recursive: true })
  await git(p.cwd, 'worktree', 'add', '-b', 'dsh-pro/' + v.id, dir, base)
  return { dir, base, sha: base }
}
export async function worktree(p, v, w) {
  const dir = join(root(p), 'trees', v.id, w.run)
  await git(p.cwd, 'worktree', 'add', '-b', `dsh-pro/${v.id}-${w.run}`, dir, v.sha)
  return dir
}
export function safeFile(base, name) {
  const r = relative(base, resolve(base, name))
  check(r && !r.startsWith('..') && !isAbsolute(r) && !r.split('/').includes('.git'), '文件必须在工作树内')
  let dir = base
  for (const part of r.split('/')) {
    dir = join(dir, part)
    try {
      check(!lstatSync(dir).isSymbolicLink(), '不写入符号链接')
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
  return dir
}
export function write(base, name, value) {
  const file = safeFile(base, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, value, { mode: 0o600 })
}
export async function commit(dir, summary) {
  await git(dir, 'add', '-A', '--', '.')
  const changed = await git(dir, 'diff', '--cached', '--name-only')
  if (changed) {
    check(
      !changed
        .split('\n')
        .some((x) => /(^|\/)(\.env($|\.)|node_modules\/|id_rsa|\.npmrc|\.DS_Store)|\.(pem|key)$/.test(x)),
      '检测到不应纳入提交的文件，请清理后重试。',
    )
    await git(dir, 'diff', '--cached', '--check')
    await git(dir, 'commit', '-m', summary)
  }
  return head(dir)
}
export async function integrate(v, w, summary) {
  check(
    (await head(v.dir)) === v.sha && !(await git(v.dir, 'status', '--porcelain')),
    '集成目录已经发生变化，请核对。',
  )
  try {
    await git(v.dir, 'merge', '--squash', w.tip)
    return await commit(v.dir, summary)
  } catch (err) {
    throw new Error('集成受阻，请在候选目录核对冲突：' + err.message)
  }
}
export async function undoTasks(p, v, tasks, summary) {
  check(
    (await head(v.dir)) === v.sha && !(await git(v.dir, 'status', '--porcelain')),
    '候选工作树已改变，不能撤销。',
  )
  const refs = tasks
    .filter((t) => t.status === 'done' && t.integrated && t.tip !== t.base)
    .map((t) => t.integrated)
  check(refs.length, '没有可单独撤销的集成提交。')
  const order = (await git(v.dir, 'rev-list', '--first-parent', v.base + '..' + v.sha))
    .split('\n')
    .filter((h) => refs.includes(h))
  check(order.length === refs.length, '集成记录与候选不一致，已停止。')
  const dir = join(root(p), 'trees', v.id, 'undo-' + crypto.randomUUID())
  await git(p.cwd, 'worktree', 'add', '--detach', dir, v.sha)
  try {
    await git(dir, 'revert', '--no-commit', ...order)
    const corrected = await commit(dir, summary)
    check((await head(v.dir)) === v.sha && !(await git(v.dir, 'status', '--porcelain')), '工作树已变化。')
    await git(v.dir, 'merge', '--ff-only', corrected)
    return corrected
  } catch (e) {
    throw Error('未能自动撤销，请核对改动：' + e.message)
  } finally {
    // This directory is private to this single revert attempt; it contains no agent or operator edits.
    await git(p.cwd, 'worktree', 'remove', '--force', dir).catch(() => {})
  }
}
export async function log(dir, max = 100) {
  const value = await git(
    dir,
    '-c',
    'core.quotePath=false',
    'log',
    '-n',
    String(max),
    '--format=%x1e%H%x1f%aI%x1f%s%x1f%b%x1d',
    '--name-only',
  ).catch(() => null)
  if (!value) return []
  return value
    .split('\x1e')
    .filter(Boolean)
    .map((block) => {
      const [meta, paths = ''] = block.split('\x1d')
      const [sha, at, title, body = ''] = meta.split('\x1f')
      const reverts = body.match(/^This reverts commit ([0-9a-f]{40,64})\.?/m)?.[1]
      return {
        sha,
        at,
        title,
        reverts,
        files: paths.split('\n').filter(Boolean).slice(0, 150),
        ref: issueOf(title || ''),
      }
    })
    .filter((c) => /^[a-f0-9]{40,64}$/.test(c.sha))
}
export async function deliver(p, v) {
  check((await git(p.cwd, 'branch', '--show-current')) === p.branch, '主工作区不在默认分支。')
  check(!(await git(p.cwd, 'status', '--porcelain')), '主工作区仍有未提交变更。')
  check((await head(v.dir)) === v.accepted && v.accepted === v.sha, '验收后候选已改变，需重新验证。')
  check(!(await git(v.dir, 'status', '--porcelain')), '验收后候选目录有额外改动。')
  check([v.base, v.sha].includes(await head(p.cwd)), '默认分支已改变，请先重新集成。')
  const tag = await git(p.cwd, 'tag', '-l', v.version)
  check(!tag || (await git(p.cwd, 'rev-list', '-1', v.version)) === v.sha, '存在同名标签，不能覆盖。')
  await git(p.cwd, 'merge', '--ff-only', v.sha)
  if (!tag) await git(p.cwd, 'tag', v.version, v.sha)
}
