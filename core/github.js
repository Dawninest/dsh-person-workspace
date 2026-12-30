import { check, field, run, id } from './system.js'

export function parseRepo(input) {
  const raw = field(input, 'GitHub 仓库地址', 320)
  const m = raw.match(
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z\d](?:[a-z\d-]{0,37}[a-z\d])?)\/([a-z\d_.-]{1,104})\/?$/i,
  )
  const repo = m?.[2].replace(/\.git$/i, '')
  check(
    repo && !/^\.+$/.test(repo) && repo.length <= 100,
    '请填写具体仓库地址，例如 https://github.com/owner/repo',
  )
  return m[1] + '/' + repo
}
export async function gh(path, method = 'GET', payload) {
  const args = ['api', '--hostname', 'github.com', '--include', '--method', method, path]
  if (payload) args.push('--input', '-')
  // gh takes JSON through stdin via a pipe; credentials stay inside gh.
  let out
  try {
    if (payload) {
      const { spawn } = await import('node:child_process')
      const { which, searchPath } = await import('./system.js')
      out = await new Promise((ok, fail) => {
        const cp = spawn(which('gh'), args, {
          timeout: 25000,
          env: { ...process.env, PATH: searchPath, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
        })
        let text = '',
          err = ''
        cp.stdout.on('data', (b) => (text += b))
        cp.stderr.on('data', (b) => (err += b))
        cp.on('error', fail)
        cp.on('close', (code) => (code === 0 ? ok(text) : fail(new Error(err))))
        cp.stdin.on('error', () => {})
        cp.stdin.end(JSON.stringify(payload))
      })
    } else out = await run('gh', args)
  } catch (e) {
    if (/未找到 gh|ENOENT/.test(e.message)) throw new Error('未找到 GitHub CLI，请安装 gh 后重试。')
    if (/login|auth token|401|not logged|authenticate/i.test(e.message))
      throw new Error('请在终端运行 gh auth login --hostname github.com 登录，再重新验证。')
    if (/404/.test(e.message)) throw new Error('仓库或条目不存在，或当前 GitHub 账号无权访问。')
    if (/403|410|scope/.test(e.message))
      throw new Error('GitHub 拒绝访问，请检查仓库权限、Issues 设置和授权范围。')
    if (/422/.test(e.message))
      throw Object.assign(new Error('GitHub 无法保存该条目，请检查名称、版本或重复记录。'), { status: 422 })
    throw new Error('GitHub 连接失败，请检查网络和 GitHub CLI 登录状态后重试。')
  }
  const split = out.search(/\r?\n\r?\n/)
  check(split > 0, 'GitHub 返回格式异常')
  return {
    scopes:
      out
        .slice(0, split)
        .match(/^x-oauth-scopes:[ \t]*(.*)$/im)?.[1]
        ?.trim()
        .split(/,\s*/) || [],
    body: JSON.parse(out.slice(split).trim() || 'null'),
  }
}
export class Github {
  constructor(api = gh) {
    this.api = api
  }
  async verify(url) {
    const requested = parseRepo(url)
    const [user, repo] = await Promise.all([this.api('user'), this.api('repos/' + requested)])
    const r = repo.body
    check(
      r?.id && user.body?.login && r.full_name?.toLowerCase() === requested.toLowerCase(),
      '仓库地址已变化，请填写 GitHub 显示的实际仓库地址。',
    )
    check(!r.archived && !r.disabled, '仓库已归档或不可用，无法写入。')
    check(
      r.permissions?.push === true && r.permissions?.pull === true,
      '当前账号对该仓库没有代码读写权限，请切换到 Write 或更高权限的账号。',
    )
    check(r.has_issues, '请在仓库 Settings → General 中启用 Issues 后重试。')
    // Never infer an app/token grant from a readable public repository.
    const scopes = repo.scopes
    check(
      scopes.includes('repo') || (!r.private && scopes.includes('public_repo')),
      '无法确认当前凭据的写权限。请使用具有仓库授权的 gh 登录；暂不接受无法核实权限的细粒度令牌。',
    )
    const p = {
      id: String(r.id),
      name: r.full_name,
      login: user.body.login,
      branch: r.default_branch || 'main',
      url: 'https://github.com/' + r.full_name,
    }
    await Promise.all(
      ['issues', 'milestones'].map((k) => this.api('repos/' + p.name + '/' + k + '?per_page=1')),
    )
    return p
  }
  async pages(p, type) {
    let all = []
    for (let page = 1; ; page++) {
      const { body } = await this.api(`repos/${p.name}/${type}?state=all&per_page=100&page=${page}`)
      check(Array.isArray(body), 'GitHub 分页返回异常')
      all.push(...body)
      if (body.length < 100) return all
    }
  }
  async load(p) {
    const [issues, milestones, tags, releases] = await Promise.all(
      ['issues', 'milestones', 'tags', 'releases'].map((k) => this.pages(p, k)),
    )
    return {
      issues: issues.filter((i) => !i.pull_request).map(normalIssue),
      milestones: milestones.map((m) => ({
        number: m.number,
        title: m.title,
        goal: m.description,
        state: m.state,
      })),
      tags: tags.map((t) => ({ name: t.name, sha: t.commit.sha })),
      releases: releases.map((r) => ({ name: r.tag_name, draft: r.draft, pre: r.prerelease })),
    }
  }
  async create(p, kind, v, key = id()) {
    const milestone = kind === 'milestone',
      type = milestone ? 'milestones' : 'issues'
    const marker = '<!-- dsh-pro:' + key + ' -->'
    const text = [v.body, marker].filter(Boolean).join('\n\n')
    const payload = milestone
      ? { title: v.title, description: text }
      : {
          title: v.title,
          body: text,
          type: kind === 'bug' ? 'Bug' : 'Feature',
          ...(v.milestone ? { milestone: v.milestone } : {}),
        }
    const path = 'repos/' + p.name + '/' + type
    if (!milestone) payload.body += '\n\n<!-- dsh-pro-kind:' + kind + ' -->'
    try {
      return (await this.api(path, 'POST', payload)).body
    } catch (e) {
      if (milestone || e.status !== 422) throw e
      delete payload.type
      if (kind === 'bug') payload.labels = ['bug']
      return (await this.api(path, 'POST', payload)).body
    }
  }
  async edit(p, item, values) {
    const url = 'repos/' + p.name + '/issues/' + item.n
    const live = (await this.api(url)).body
    check(
      !live.pull_request && live.id === item.id && live.updated_at === item.updated,
      'Issue 已变更，请先同步后再处理。',
    )
    return normalIssue((await this.api(url, 'PATCH', values)).body)
  }
}
export function normalIssue(i) {
  const labels = (i.labels || []).map((l) => l.name || l)
  return {
    id: i.id,
    n: i.number,
    title: i.title,
    body: i.body || '',
    state: i.state,
    reason: i.state_reason,
    updated: i.updated_at,
    kind:
      /^bug$/i.test(i.type?.name || '') ||
      labels.some((n) => /^bug$|^缺陷$/i.test(n)) ||
      (!i.type?.name && i.body?.includes('<!-- dsh-pro-kind:bug -->'))
        ? 'bug'
        : 'feature',
    milestone: i.milestone?.number || null,
    labels,
    ref: i.body?.match(/关联需求[：: ]*\s*#(\d+)/)?.[1],
  }
}
