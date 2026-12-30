import { Store } from './store.js'
import { Github, normalIssue } from './github.js'
import { Models, projectModel, sameModel } from './model.js'
import { Discussions, attention, criteria } from './discussion.js'
import { isVersion, versionTaken, ready } from './workflow.js'
import { now, id, check, field, jsonOf } from './system.js'
import * as repo from './git.js'
import { commit, git, head, subject } from './git.js'
import {
  getCases,
  getTasks,
  knowledge,
  validatePlan,
  devPrompt,
  planPrompt,
  reviewPrompt,
  qaPrompt,
} from './plan.js'
import { applyPrototypeDecision, protoPrompt, readWireframe, renderWireframe } from './prototype.js'
import { applyUIApproval, canDesignUI, readUIDesign, uiDesignInput, uiDesignPrompt } from './ui-design.js'
import { snapshot, verifyUI } from './accept.js'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { pluginId } from './identity.js'

const stamp = () => id().slice(0, 12)
const active = ['prototyping', 'designing', 'planning', 'develop', 'testing']
const needsHuman = new Set([
  'chat',
  'chatStop',
  'chatRead',
  'chatModels',
  'selectModel',
  'discardDraft',
  'connect',
  'check',
  'milestone',
  'new',
  'edit',
  'start',
  'approve',
  'designUI',
  'approveUI',
  'decide',
  'accept',
  'release',
  'close',
  'correct',
  'continue',
  'pause',
  'retry',
  'unlink',
  'cancel',
  'prototype',
])
const issue = (p, n) => p.issues.find((i) => i.n === Number(n))
const clean = (s) => s.replace(/\s*<!-- dsh-pro(?:-kind:(?:feature|bug)|:[\da-f-]+) -->/g, '').trim()
const titleOf = (i) =>
  i.title
    .replace(/(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:[\w.-]+\/[\w.-]+)?#\d+|#\d+/gi, '')
    .trim()
    .slice(0, 115) || '交付改动'
const message = (v, n, title) =>
  subject(
    v.r.find((x) => x.n === n),
    titleOf({ title }),
  )
function version(s) {
  check(isVersion(s), '目标版本示例：v1.0.0')
  return s
}
function dependents(v, items) {
  const set = new Set(items.map((w) => w.i))
  for (const t of v.tasks) if (t.after.some((i) => set.has(i))) set.add(t.i)
  return v.tasks.filter((t) => set.has(t.i))
}
function reopen(v, affected, text) {
  for (const t of affected) {
    const { base, dir, tip, integrated, run, session, summary } = t
    ;(t.previous ??= []).push({ base, dir, tip, integrated, run, session, summary })
    t.status = 'waiting'
    t.brief += '\n在当前代码上小范围修正并复查：' + text
    for (const key of ['dir', 'run', 'tip', 'integrated', 'error', 'session', 'summary', 'input', 'lastRun'])
      delete t[key]
  }
  delete v.accepted
  delete v.report
  v.stage = 'develop'
  v.error = null
  v.paused = false
}
function planOf(p, n) {
  const v = p.v,
    w = v?.tasks.find((t) => t.i === Number(n))
  check(w, '找不到执行子任务。')
  return w
}
function proofOf(p, name) {
  check(/^[a-f0-9-]{36}\.png$/.test(name), '无效证据')
  return 'data:image/png;base64,' + readFileSync(join(repo.root(p), 'proof', name)).toString('base64')
}
function publicP(p) {
  const { history = [], dialog, ...base } = p
  return {
    ...base,
    lastChatModel: !p.model ? projectModel(p) : undefined,
    draft: dialog?.draft,
    history: history.map((v) => ({
      version: v.version,
      sha: v.sha,
      id: v.id,
      date: v.date,
      notes: v.notes,
      r: v.r,
      report: v.report,
    })),
    logs: p.logs.slice(0, 100),
    issues: p.issues.map((i) => ({ ...i, body: clean(i.body) })),
  }
}
function finishDraft(p, number) {
  const { draftId, chatTurn } = p.pending || {}
  if (draftId && p.dialog?.draft?.id === draftId) {
    const turn = p.dialog.turns.find((t) => t.id === draftId)
    if (turn) turn.issue = number
    delete p.dialog.draft
  }
  if (chatTurn) {
    const turn = p.dialog?.turns.find((t) => t.id === chatTurn)
    if (turn) {
      turn.issue = number
      turn.reply = '已登记到 GitHub。'
      delete turn.error
    }
  }
}
export class Engine {
  constructor({ store = new Store(), github = new Github(), models = new Models(), verify = verifyUI } = {}) {
    this.s = store
    this.gh = github
    this.models = models
    this.verify = verify
    this.jobs = new Map()
    this.discussions = new Discussions(this)
    this.stopped = false
  }
  save(p, msg, details) {
    this.s.save(p, msg, details)
  }
  all() {
    return this.s.all().map((p) => {
      const items = attention(p)
      return {
        id: p.id,
        at: p.at,
        name: p.name,
        blocked: p.blocked,
        rev: p.rev,
        version: p.v?.version,
        stage: p.v?.stage,
        paused: p.v?.paused,
        waiting: !!items.length,
        items,
        tasks:
          p.v?.tasks.map(({ i, n, title, status, started, updated }) => ({
            i,
            n,
            title,
            status,
            started,
            updated,
          })) || [],
        recent: p.logs.slice(0, 1),
      }
    })
  }
  state(pid) {
    const p = this.s.get(pid)
    check(p, '请先连接 GitHub 仓库。')
    // Only expose live counters for this run. Never persist partial model output
    // or bump the project revision for every streamed chunk.
    const job = p.v?.job
    if (job) job.activity = this.jobs.get(job.run)?.activity
    return { ...publicP(p), events: this.s.events(pid) }
  }
  async guard(p, fresh = false) {
    if (!fresh && !p.blocked && Date.now() - p.checked < 60000) return
    try {
      const live = await this.gh.verify(p.url)
      check(live.id === p.id && live.login === p.login, '绑定账号或仓库已变更，请重新连接。')
      await repo.validate(p)
      p.checked = Date.now()
      p.blocked = null
    } catch (e) {
      p.blocked = e.message
      this.save(p, '连接待恢复', p.blocked)
      this.discussions.running.get(p.id)?.controller.abort()
      this.abort(p.id)
      throw e
    }
  }
  async connect(a) {
    const live = await this.gh.verify(a.url)
    if (a.op === 'check') return live
    check(live.id === a.repoId && a.login === live.login, '请先核对当前账号和仓库。')
    return this.s.locked(live.id, async () => {
      const previous = this.s.get(live.id)
      let cwd
      try {
        cwd = await repo.openRepo(live, a.local, previous?.cwd)
      } catch (error) {
        throw Object.assign(error, { code: 'LOCAL_REPO' })
      }
      const load = await this.gh.load(live)
      const p = {
        history: [],
        logs: [],
        ...previous,
        ...live,
        ...load,
        cwd,
        at: now(),
        checked: Date.now(),
        synced: now(),
        blocked: null,
      }
      await this.index(p)
      this.save(p, previous ? '已恢复仓库连接' : '已连接 GitHub', p.name)
      return this.state(p.id)
    })
  }
  async index(p) {
    const dirs = [
      p.cwd,
      p.v?.dir,
      ...(p.v?.tasks || []).filter((w) => w.status === 'running').map((w) => w.dir),
    ].filter(Boolean)
    const commits = (await Promise.all(dirs.map((d) => repo.log(d)))).flat()
    const map = new Map([...p.logs, ...commits].map((c) => [c.sha, c]))
    p.logs = [...map.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 2000)
    const reverts = new Map(p.logs.filter((c) => c.reverts).map((c) => [c.reverts, c.sha]))
    for (const v of [p.v, ...p.history].filter(Boolean))
      for (const d of v.decisions || []) {
        for (const h of d.reverted || []) reverts.set(h, d.undo)
      }
    for (const c of p.logs) {
      c.revertedBy = reverts.get(c.sha)
      const n = p.links?.[c.sha] || c.ref?.n
      const i = issue(p, n)
      c.issue = i && (p.links?.[c.sha] || c.ref?.kind === i.kind) ? i.n : null
    }
  }
  async sync(p) {
    const result = await this.gh.load(p)
    Object.assign(p, result)
    p.synced = now()
    const v = p.v
    if (v && v.stage !== 'released') {
      const changed = v.r.filter((q) => {
        const live = issue(p, q.n)
        return (
          !live ||
          live.state === 'closed' ||
          live.title !== q.title ||
          clean(live.body) !== q.body ||
          live.milestone !== v.m ||
          live.kind !== q.kind
        )
      })
      changed.push(
        ...p.issues.filter((i) => i.milestone === v.m && i.state === 'open' && !v.r.some((q) => q.n === i.n)),
      )
      if (changed.length) {
        v.drift = changed.map((q) => q.n)
        v.paused = true
        this.abort(p.id)
      } else delete v.drift
    }
    if (p.pending) {
      const marker = '<!-- dsh-pro:' + p.pending.key + ' -->'
      const created = [...p.issues, ...p.milestones].find((x) => (x.body || x.goal || '').includes(marker))
      if (created) {
        finishDraft(p, created.n)
        delete p.pending
      }
    }
    await this.index(p)
    this.save(p, '已同步 GitHub', p.issues.length + ' 条 Issue')
  }
  // Called with the project lock and after the caller has checked the owner's
  // authority. The pending marker also covers an interrupted chat publication.
  async register(p, a, chatTurn) {
    check(!p.pending, '上次创建结果不明，请先同步并核对。')
    const isMilestone = a.op === 'milestone'
    if (a.draftId) {
      check(!isMilestone && p.dialog?.draft?.id === a.draftId, '草稿已经更新或已登记，请重新核对。')
      const live = this.discussions.running.get(p.id)
      check(!live || live.id === chatTurn, '请等待当前回复完成后再确认。')
    }
    const title = field(a.title, '标题', 110)
    const kind = isMilestone ? 'milestone' : a.kind === 'bug' ? 'bug' : 'feature'
    if (isMilestone) version(title)
    if (a.m) check(p.milestones.some((m) => m.number === Number(a.m)), '请选择已有版本。')
    if (a.parent) check(issue(p, a.parent), '关联需求不存在。')
    const acceptance = a.draftId
      ? field(a.criteria, '验收条件', 4800)
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => '- ' + s)
          .join('\n')
      : ''
    const body = [
      a.parent ? '关联需求 #' + Number(a.parent) : '',
      a.draftId ? field(a.body, '需求说明', 8000) : String(a.body || ''),
      acceptance ? '## 验收条件\n' + acceptance : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    const key = id()
    p.pending = { key, title, at: now(), draftId: a.draftId, chatTurn }
    this.save(p, '正在登记 ' + title)
    const res = await this.gh.create(p, kind, { title, body, milestone: Number(a.m) || null }, key)
    finishDraft(p, res.number)
    delete p.pending
    if (isMilestone) p.milestones.unshift({ title, number: res.number, state: 'open', goal: body })
    else p.issues.unshift(normalIssue(res))
    this.save(p, isMilestone ? '已创建 ' + title : '已登记 #' + res.number + ' ' + title)
  }
  async call(a, human = false) {
    const { op, pid } = a
    if (op === 'list') return this.all()
    if (op === 'get') return this.state(pid)
    if (needsHuman.has(op)) check(human, '该操作需由本人在控制端完成。')
    if (op === 'chatRead' || op === 'chatModels') {
      const p = this.s.get(pid)
      check(p, '请先连接 GitHub 仓库。')
      return op === 'chatRead' ? this.discussions.read(p) : this.models.catalog()
    }
    if (op === 'selectModel') {
      const model = await this.models.resolve({
        provider: field(a.model?.provider, '模型服务', 250),
        id: field(a.model?.id, '模型', 250),
      })
      return this.s.locked(String(pid), async () => {
        const p = this.s.get(pid)
        check(p && !p.blocked, '请先连接 GitHub 仓库。')
        if (!(a.initial && p.model) && !sameModel(p.model, model)) {
          p.model = model
          this.save(p)
        }
        return this.state(pid)
      })
    }
    if (['chat', 'chatStop', 'discardDraft'].includes(op)) return this.discussions.start(a)
    if (op === 'check' || op === 'connect') return this.connect(a)
    const result = await this.s.locked(String(pid), async () => {
      const p = this.s.get(pid)
      check(p, '请先连接 GitHub 仓库。')
      if (a.expected !== undefined) check(p.rev === a.expected, '项目状态已更新，请核对后再操作。')
      const v = p.v
      if (op === 'proof') return proofOf(p, a.name)
      if (op === 'preview') {
        check(v, '暂无候选')
        return snapshot(v)
      }
      if (op === 'diff') {
        check(
          p.logs.some((c) => c.sha === a.sha),
          '未知提交',
        )
        return (await git(p.cwd, 'show', '--format=short', '--stat', '--patch', a.sha)).slice(0, 65000)
      }
      if (op === 'pause') {
        check(v, '暂无里程碑')
        v.paused = true
        this.abort(p.id)
        this.save(p, '暂停派工')
        return this.state(pid)
      }
      await this.guard(p, true)
      if (op === 'sync') await this.sync(p)
      else if (op === 'new' || op === 'milestone') await this.register(p, a)
      else if (op === 'cancel') {
        check(p.pending, '暂无未确认请求')
        delete p.pending
        this.save(p, '已人工核对未确认请求')
      } else if (op === 'edit' || op === 'close') {
        const i = issue(p, a.n)
        check(i, '找不到 Issue')
        if (op === 'close')
          check(
            p.history.some(
              (h) =>
                h.r.some((q) => q.n === i.n && q.title === i.title && q.body === clean(i.body)) &&
                h.accepted === h.sha,
            ),
            '仅可关闭实际验收交付的 Issue。',
          )
        const values =
          op === 'close'
            ? { state: 'closed', state_reason: 'completed' }
            : {
                title: field(a.title),
                body: String(a.body || '') + '\n\n<!-- dsh-pro-kind:' + i.kind + ' -->',
                milestone: Number(a.m) || null,
              }
        Object.assign(i, await this.gh.edit(p, i, values))
        this.save(p, (op === 'close' ? '已关闭' : '已更新') + ' #' + i.n)
        await this.sync(p)
      } else if (op === 'link') {
        check(human && p.logs.some((x) => x.sha === a.sha) && issue(p, a.n), '请核对提交与 Issue')
        ;(p.links ??= {})[a.sha] = Number(a.n)
        await this.index(p)
        this.save(p, '已修正关联 #' + a.n, a.sha)
      } else if (op === 'start') {
        check(!v || v.stage === 'released', '请先完成当前里程碑。')
        if (this.models.ctx && !a.standalone) p.model = await this.models.resolve(projectModel(p))
        await this.sync(p)
        const milestone = p.milestones.find((m) => m.number === Number(a.m) && m.state === 'open')
        check(milestone, '请选择开放的目标版本。')
        const scope = p.issues.filter((i) => i.milestone === milestone.number && i.state === 'open')
        check(scope.length, '请先给该版本分配至少一条开放的 Issue。')
        const ver = version(milestone.title)
        check(!versionTaken(p, ver), '该版本已存在。')
        const v2 = {
          id: stamp(),
          m: milestone.number,
          version: ver,
          slug: 'deliver-' + ver.replaceAll('.', '-'),
          goal: field(a.goal, '里程碑目标'),
          engine: ['codex', 'manual'].includes(a.engine) ? a.engine : 'dsh',
          standalone: !!a.standalone,
          stage: 'prototyping',
          tasks: [],
          decisions: [],
          reports: [],
          r: scope.map((i) => ({
            n: i.n,
            title: i.title,
            body: clean(i.body),
            kind: i.kind,
            checks: criteria(clean(i.body), i.title),
          })),
          revision: 1,
        }
        Object.assign(v2, await repo.startBranch(p, v2))
        p.v = v2
        this.save(p, '启动 ' + ver, v2.goal)
      } else {
        check(v, '请先启动里程碑。')
        await this.transition(p, v, a, human)
      }
      return this.state(pid)
    })
    if (this.auto) this.pump().catch(() => {})
    return result
  }
  async transition(p, v, a, human) {
    const op = a.op
    if (op === 'approve' || op === 'prototype') {
      if (op === 'approve') await this.sync(p)
      this.save(p, ...applyPrototypeDecision(v, { op, checks: a.checks, text: a.text }))
    } else if (op === 'designUI') {
      check(canDesignUI(v), '请先确认原型，并恢复当前 UI 设计阶段。')
      v.uiDirection = field(a.direction, '设计方向', 1600)
      v.stage = 'designing'
      v.error = null
      this.save(p, '开始 UI 设计', v.uiDirection)
    } else if (op === 'approveUI') {
      await this.sync(p)
      this.save(p, ...applyUIApproval(v))
    } else if (op === 'continue' || op === 'retry') {
      check(!v.drift, '请先同步并处理变更。')
      check(!v.job, '当前作业尚未停止。')
      if (a.i) {
        const w = planOf(p, a.i)
        check(['blocked', 'manual'].includes(w.status), '任务状态已变化。')
        if (w.status === 'manual') check(a.release === true, '请先确认工作树已释放。')
        w.status = 'waiting'
        w.error = null
        w.run = null
        w.session = null
      }
      v.paused = false
      v.error = null
      this.save(p, '恢复里程碑')
    } else if (op === 'decide') {
      check(
        !v.job && !v.tasks.some((t) => ['running', 'manual'].includes(t.status)),
        '请先暂停并释放正在执行的任务。',
      )
      check(v.stage !== 'released', '已定版的变更请使用新版本。')
      const why = field(a.text)
      v.decisions.push({ at: now(), text: why })
      if (v.drift) {
        const scope = p.issues.filter((i) => i.milestone === v.m && i.state === 'open')
        check(scope.length, '此版本没有待处理的 Issue。')
        v.r = scope.map((i) => ({
          n: i.n,
          title: i.title,
          body: clean(i.body),
          kind: i.kind,
          checks: criteria(clean(i.body), i.title),
        }))
        delete v.drift
      }
      v.revision++
      v.feedback = why
      delete v.prototypeDiscussion
      v.stage = 'prototyping'
      v.paused = false
      v.error = null
      if (v.archivedAs) {
        v.slug = 'deliver-' + v.version.replaceAll('.', '-') + '-r' + v.revision
        delete v.archivedAs
      }
      ;(v.previous ??= []).push({
        tasks: v.tasks, sha: v.sha, cases: v.cases, report: v.report,
        uiDesign: v.uiApproved ? v.uiDesign : undefined,
      })
      v.tasks = []
      delete v.uiDesign
      delete v.uiDirection
      delete v.uiDesignId
      delete v.uiApproved
      delete v.accepted
      delete v.cases
      delete v.report
      this.save(p, '重新确认需求', why)
    } else if (op === 'correct') {
      check(!v.job && ['acceptance', 'testing', 'accepted', 'develop'].includes(v.stage), '候选尚未就绪。')
      check(!v.tasks.some((t) => ['running', 'manual'].includes(t.status)), '请先暂停运行中的工作。')
      const w = planOf(p, a.i),
        why = field(a.text)
      check(w.status === 'done', '请选择已集成的任务。')
      check(!v.drift, '请先重新确认变更的需求。')
      const affected = dependents(v, [w]),
        ids = affected.map((t) => t.i)
      const base = v.sha
      if (a.undo)
        v.sha = await repo.undoTasks(
          p,
          v,
          affected,
          message(v, w.n, '撤销 W' + ids.join('、W') + ' 的集成改动'),
        )
      v.decisions.push({
        at: now(),
        text: why,
        affected: ids,
        base,
        undo: a.undo ? v.sha : null,
        reverted: a.undo ? affected.filter((t) => t.tip !== t.base).map((t) => t.integrated) : [],
      })
      reopen(v, affected, why)
      this.save(p, '局部纠错 · W' + ids.join('、W'), why)
    } else if (op === 'claim') {
      const w = planOf(p, a.i)
      check(
        !projectModel(p) || sameModel(a.model, projectModel(p)),
        '请使用与项目对话一致的服务商和模型领取任务。',
      )
      check(
        v.stage === 'develop' && !v.paused && ready(w, v) && v.engine === 'manual',
        '请选择可领取的手动执行任务。',
      )
      check(await this.dispatch(p, v, w, 'manual'), '已达并发上限。')
    } else if (op === 'report') {
      const w = planOf(p, a.i)
      if (w.lastRun === a.run && a.run) return
      check(w.status === 'manual' && w.run === a.run && a.run && !v.paused, '执行编号已过期。')
      check(!w.model || sameModel(a.model, w.model), '回传模型与领取任务时的模型不一致。')
      await this.finish(p, v, w, field(a.summary))
    } else if (op === 'accept') {
      check(
        v.stage === 'acceptance' && a.sha === v.sha && v.report?.sha === v.sha && v.report?.pass,
        '只能验收当前已验证的构建。',
      )
      await this.sync(p)
      check(!v.drift && !v.paused, '需求发生变化，请重新确认。')
      check(
        (await head(v.dir)) === v.sha && !(await git(v.dir, 'status', '--porcelain')),
        '候选工作树有变化。',
      )
      v.accepted = v.sha
      v.stage = 'accepted'
      this.save(p, '本人已验收', v.sha)
    } else if (op === 'release') {
      await this.sync(p)
      check(
        v.stage === 'accepted' && a.sha === v.accepted && v.accepted === v.sha && !v.paused,
        '需要本人先验收当前版本。',
      )
      await repo.deliver(p, v)
      v.stage = 'released'
      v.date = now()
      v.notes = v.r.map((q) => (q.kind === 'bug' ? '修复' : '新增') + ' #' + q.n + ' ' + q.title).join('\n')
      p.history.unshift(structuredClone(v))
      this.save(p, '本地定版 ' + v.version, v.sha)
    } else throw new Error('不支持的操作。')
  }
  async dispatch(p, v, w, engine) {
    // Hold the same lease across all projects until the new owner is durable.
    return this.s.locked('dispatch', async () => {
      const used = this.all()
        .flatMap((x) => x.tasks)
        .filter((t) => ['running', 'manual'].includes(t.status)).length
      if (used >= 3) return false
      await this.prepare(p, v, w, engine)
      if (engine === 'manual') this.save(p, '外部领取 W' + w.i, w.run)
      else this.launch(p, v, w)
      return true
    })
  }
  async prepare(p, v, w, engine) {
    w.run = stamp()
    w.engine = engine
    w.model = projectModel(p)
    w.started = now()
    w.attempt++
    if (!w.dir) {
      w.base = v.sha
      w.dir = await repo.worktree(p, v, w)
    }
    w.status = engine === 'manual' ? 'manual' : 'running'
    w.input = devPrompt(p, v, w)
  }
  async finish(p, v, w, summary) {
    const status = await git(w.dir, 'status', '--porcelain', '-uall')
    check((await head(w.dir)) === w.base, '任务分支含额外提交，请交接核对后再试。')
    const touched = [
      ...(await git(w.dir, 'diff', 'HEAD', '--no-renames', '--name-only', '-z')).split('\0'),
      ...(await git(w.dir, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0'),
    ].filter(Boolean)
    check(
      touched.every((path) => w.files.includes(path)),
      '超出文件范围：' + touched.filter((f) => !w.files.includes(f)).join('、'),
    )
    for (const f of touched) repo.safeFile(w.dir, f)
    check(status || w.attempt > 1, '执行结束但未发现文件变更。')
    w.tip = await commit(w.dir, message(v, w.n, w.title))
    w.summary = summary.slice(0, 2000)
    w.status = 'review'
    w.lastRun = w.run
    w.updated = now()
    this.save(p, '交付 W' + w.i, w.tip)
  }
  abort(pid) {
    for (const j of this.jobs.values()) if (j.pid === pid) j.controller.abort()
  }
  async pump() {
    if (this.busy || this.stopped) return
    this.busy = true
    try {
      for (const item of this.s.all()) {
        const current = item.v
        if (this.auto && current && !!current.standalone === !!this.models.ctx) continue
        if (!current || current.paused || item.blocked || !active.includes(current.stage) || current.error)
          continue
        await this.s.locked(item.id, async () => {
          const p = this.s.get(item.id),
            v = p.v
          if (!v || p.blocked || v.paused || v.error || !active.includes(v.stage)) return
          try {
            await this.guard(p)
            if (v.job || v.tasks.some((w) => w.status === 'running')) {
              for (const j of [v.job, ...v.tasks.filter((w) => w.status === 'running')].filter(Boolean)) {
                let exists = true
                try {
                  process.kill(j.pid, 0)
                } catch {
                  exists = false
                }
                if (!exists || (j.pid === process.pid && !this.jobs.has(j.run))) {
                  if (j === v.job) delete v.job
                  else {
                    j.status = 'blocked'
                    j.error = '会话已中断，请核对工作树。'
                  }
                  v.error = '执行者已离线，请核对后恢复。'
                  this.save(p, v.error)
                  return
                }
              }
              if (v.job) return
            }
            if (v.stage !== 'develop') {
              this.launch(p, v)
              return
            }
            const w = v.tasks.find((w) => w.status === 'review')
            if (w) {
              if (w.tip !== w.base) v.sha = await repo.integrate(v, w, message(v, w.n, w.title))
              w.integrated = v.sha
              w.status = 'done'
              w.updated = now()
              await this.index(p)
              this.save(p, '已集成 W' + w.i, w.title)
            }
            if (v.tasks.length && v.tasks.every((w) => w.status === 'done')) {
              knowledge(v)
              await validatePlan(v, true)
              v.sha = await commit(v.dir, message(v, v.r[0].n, '更新交付清单'))
              v.stage = 'testing'
              this.save(p, '生成独立测试候选', v.sha)
              return
            }
            if (v.engine === 'manual') return
            for (const next of v.tasks.filter((t) => ready(t, v))) {
              if (!(await this.dispatch(p, v, next, v.engine))) break
            }
          } catch (err) {
            v.error = err.message
            this.save(p, '等待处理', err.message)
          }
        })
      }
    } finally {
      this.busy = false
    }
  }
  launch(p, v, w) {
    const controller = new AbortController(),
      run = w?.run || stamp(),
      pid = p.id
    const current = w || (v.job = { run, started: now(), model: projectModel(p) })
    current.pid = process.pid
    const j = { controller, pid }
    this.jobs.set(run, j)
    this.save(p, w ? '启动 W' + w.i + ' · ' + w.engine : '阶段执行 · ' + v.stage)
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20 * 60 * 1000)])
    const update = (fn) =>
      this.s.locked(pid, async () => {
        const fresh = this.s.get(pid),
          cv = fresh.v
        const t = w ? cv.tasks.find((a) => a.run === run) : null
        if (cv.id !== v.id || (w ? !t : cv.job?.run !== run)) return
        await fn(fresh, cv, t)
      })
    const record = (sid) =>
      update((p, v, t) => {
        t.session = sid
        this.save(p, 'DSH 会话已创建', sid)
      })
    j.promise = Promise.resolve()
      .then(async () => {
        const result = w
          ? await this.models.code(w, w.input, signal, record)
          : await this.phase(p, v, signal, (activity) => {
              j.activity = activity
            })
        signal.throwIfAborted()
        await update(async (p, v, t) => {
          check(!v.paused && !p.blocked, '任务已暂停。')
          await this.guard(p)
          if (t) await this.finish(p, v, t, result)
          else {
            delete v.job
            Object.assign(v, result)
            if (result.report) {
              v.reports.push(result.report)
              const failed = result.report.results.filter((x) => !x.pass)
              if (failed.length && v.engine !== 'manual' && (v.repairCount || 0) < 2) {
                const touched = dependents(
                  v,
                  v.tasks.filter((t) => failed.some((f) => f.n === t.n)),
                )
                const text = failed
                  .map((f) => '#' + f.n + ' ' + f.title + '：' + f.error)
                  .join('\n')
                  .slice(0, 1500)
                v.repairCount = (v.repairCount || 0) + 1
                v.decisions.push({
                  at: now(),
                  text: '第 ' + v.repairCount + ' 轮自动返工：' + text,
                  base: v.sha,
                  affected: touched.map((t) => t.i),
                })
                reopen(v, touched, text)
              }
            }
            this.save(p, '阶段更新 · ' + v.stage, v.error || v.sha)
          }
        })
      })
      .catch((err) =>
        update((p, v, t) => {
          const reason = signal.aborted ? '执行已停止，请核对工作区后重试。' : err.message
          if (t) {
            t.status = 'blocked'
            t.error = reason
          } else {
            delete v.job
            v.error = reason
          }
          this.save(p, '需要处理', reason)
        }),
      )
      .finally(() => this.jobs.delete(run))
  }
  async phase(p, v, signal, notify = () => {}) {
    // Pin one route for both planning calls, without sharing their contexts.
    const model = v.job?.model || projectModel(p)
    const ask = (prompt, input, options) =>
      this.models.text(prompt, input, signal, v.dir, { model, workflow: true, ...options })
    const req = { goal: v.goal, requirements: v.r.map(({ n, title, checks }) => ({ n, title, checks })) }
    if (v.stage === 'prototyping') {
      const wireframe = readWireframe(
        await ask(
          protoPrompt,
          {
            ...req, original: v.r.map((i) => i.body), previous: v.wireframe,
            feedback: v.feedback, discussion: v.prototypeDiscussion,
          },
          { onActivity: notify },
        ),
      )
      return { stage: 'prototype', wireframe, html: renderWireframe(wireframe), sketchId: stamp(), prototypeDiscussion: undefined }
    }
    if (v.stage === 'designing') {
      const uiDesign = readUIDesign(
        await ask(uiDesignPrompt, uiDesignInput(v), { onActivity: notify }),
      )
      return { stage: 'design', uiDesign, uiDesignId: stamp() }
    }
    if (v.stage === 'planning') {
      check(
        this.models.ctx || this.models.isolated,
        '独立测试设计需要 DSH 无工具模型通道。请在 DSH 工作台恢复。',
      )
      const [development, qa] = await Promise.all([
        ask(planPrompt, {
          ...req, decisions: v.decisions, wireframe: v.wireframe, uiDesign: v.uiApproved ? v.uiDesign : undefined,
        }),
        ask(qaPrompt, req),
      ])
      notify({ step: 'validating' })
      const tasks = getTasks(v, jsonOf(development)),
        cases = getCases(v, jsonOf(qa))
      signal.throwIfAborted()
      knowledge({ ...v, tasks, cases })
      await validatePlan(v)
      const sha = await commit(v.dir, message(v, v.r[0].n, '记录已确认的需求与开发计划'))
      return { stage: 'develop', tasks, cases, sha, qaInputs: { ...req, tools: [], isolated: true } }
    }
    check(v.stage === 'testing' && v.cases?.length, '测试条件未满足。')
    check(this.models.isolated || this.models.ctx, '隔离条件未满足，无法开始独立测试。')
    const files = await snapshot(v)
    notify({ step: 'checking' })
    const [inspection, results] = await Promise.all([
      ask(reviewPrompt, { ...req, files }),
      this.verify(p, v, files, signal),
    ])
    const review = jsonOf(inspection)
    const pass =
      review.pass === true &&
      !!review.summary &&
      results.length === v.cases.length &&
      results.every((r) => r.pass === true && r.proof)
    const report = {
      at: now(),
      sha: v.sha,
      revision: v.revision,
      review,
      results,
      pass,
      candidate: v.version + '-rc.' + (v.reports.length + 1),
    }
    return {
      stage: pass ? 'acceptance' : 'testing',
      report,
      error: pass ? null : '候选未通过，请按失败证据局部纠错或复测。',
    }
  }
  async tick() {
    if (this.stopped) return
    await this.pump()
    if (this.refreshing) return
    this.refreshing = true
    try {
      for (const s of this.s.all()) {
        if (this.auto && s.v && !!s.v.standalone === !!this.models.ctx) continue
        if (s.blocked) continue
        if (Date.now() - Date.parse(s.synced) > 180000)
          await this.call({ op: 'sync', pid: s.id }).catch(() => {})
        else if (!this.last || Date.now() - this.last > 12000)
          await this.s.locked(s.id, async () => {
            const p = this.s.get(s.id),
              before = p.logs.map((c) => c.sha).join()
            await this.index(p)
            if (before !== p.logs.map((c) => c.sha).join()) this.save(p, '检测到新提交', p.logs[0]?.title)
          })
      }
      if (!this.last || Date.now() - this.last > 12000) this.last = Date.now()
    } finally {
      this.refreshing = false
    }
  }
  start() {
    this.auto = true
    this.timer = setInterval(() => this.tick().catch((err) => console.warn(`[${pluginId}]`, err.message)), 3500)
    this.timer.unref()
  }
  async stop() {
    clearInterval(this.timer)
    this.stopped = true
    const jobs = [...this.jobs.values(), ...this.discussions.running.values()]
    for (const j of jobs) j.controller.abort()
    await Promise.allSettled(jobs.map((j) => j.promise))
  }
}
