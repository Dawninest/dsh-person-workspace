import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
const root = mkdtempSync(join(tmpdir(), 'dsh-pro-test-'))
process.env.DSH_PRO_DIR = root
const { Engine } = await import('../core/engine.js')
const { Github, parseRepo } = await import('../core/github.js')
const { git, subject, issueOf, head } = await import('../core/git.js')
const { getCases, getTasks, qaPrompt, reviewPrompt, planPrompt } = await import(
  '../core/plan.js'
)
const { protoPrompt, readWireframe, renderWireframe } = await import('../core/prototype.js')
const { uiDesignPrompt, readUIDesign } = await import('../core/ui-design.js')
const { milestoneSteps } = await import('../core/workflow.js')
test.after(() => rmSync(root, { recursive: true, force: true }))
const url = 'https://github.com/fixture/ledger'
const pid = '108'
const title = '保存第一笔账单'
const item = {
  n: 32,
  id: 345,
  state: 'open',
  title,
  body: '月度记账，金额可查询。',
  kind: 'feature',
  milestone: 1,
}
const r = {
  id: 108,
  full_name: 'fixture/ledger',
  default_branch: 'main',
  has_issues: true,
  permissions: { push: true, pull: true },
}
test('仓库门禁拒绝只读、范围不明、禁用 Issues、只读授权与归档', async () => {
  for (const u of [
    '',
    'git@github.co:fixture/ledger',
    'https://github.com/fixture/ledger/tree/main',
    'https://name@github.com/fixture/ledger',
    'https://github.com/fixture/..',
  ])
    assert.throws(() => parseRepo(u))
  assert.equal(parseRepo('git@github.com:fixture/ledger.git'), 'fixture/ledger')
  function access(repo, scopes = ['repo']) {
    return new Github(async (path) => ({
      scopes,
      body: path === 'user' ? { login: 'test' } : path === 'repos/fixture/ledger' ? repo : [],
    })).verify(url)
  }
  for (const x of [
    { permissions: { pull: true } },
    { archived: true },
    { has_issues: false },
    { full_name: 'another/repo' },
  ])
    await assert.rejects(access({ ...r, ...x }))
  await assert.rejects(access(r, []))
  await assert.rejects(access({ ...r, private: true }, ['public_repo']))
  assert.equal((await access(r)).id, pid)
})
test('选择本地目录：保护已有文件、拒绝异源仓库，修正路径后可复用匹配的仓库', async (t) => {
  const local = join(root, '本地 工作区')
  mkdirSync(local)
  const marker = join(local, '.keep')
  writeFileSync(marker, '保留本地文件')
  const live = { id: '309', name: r.full_name, branch: 'main', url, login: 'fixture' }
  const e = new Engine({
    github: {
      verify: async () => live,
      load: async () => ({ issues: [], milestones: [], tags: [], releases: [] }),
    },
  })
  t.after(() => e.s.close())
  const connect = (path) =>
    e.call({ op: 'connect', url, repoId: live.id, login: live.login, local: path }, true)
  await assert.rejects(connect(marker), { code: 'LOCAL_REPO', message: /不是文件夹/ })
  await assert.rejects(connect(local), { code: 'LOCAL_REPO', message: /已有内容/ })
  assert.equal(existsSync(join(local, '.git')), false)
  await git(local, 'init', '-b', 'main')
  await git(local, 'remote', 'add', 'origin', 'https://github.com/fixture/other.git')
  await assert.rejects(connect(local), { code: 'LOCAL_REPO', message: /不一致/ })
  assert.equal(e.s.get(live.id), null)
  await git(local, 'remote', 'set-url', 'origin', url + '.git')
  const p = await connect(local)
  assert.equal((await connect('')).cwd, p.cwd)
  assert.equal(readFileSync(marker, 'utf8'), '保留本地文件')
})
test('原生引用与依赖、覆盖率约束', () => {
  assert.deepEqual(issueOf('feat: 实现账单金额计算 (#32)'), { kind: 'feature', n: 32 })
  assert.equal(subject({ kind: 'bug', n: 33 }, '修复金额浮点数精度问题'), 'fix: 修复金额浮点数精度问题 (#33)')
  for (const title of ['fix: #33', 'fix: bug[33]: 成功', 'feat: 测试', 'feat:  (#32)'])
    assert.equal(issueOf(title), null)
  assert.throws(() => subject(item, 'Fixes: #32'))
  const v = { r: [{ ...item, checks: ['新增', '持久化'] }] }
  const t = { n: 32, files: ['index.html'], title, brief: '实现保存' }
  assert.deepEqual(getTasks(v, { tasks: [t, t] })[1].after, [1])
  assert.throws(() => getTasks(v, { tasks: [{ ...t, files: ['../package.json'] }] }))
  assert.throws(
    () => getCases(v, { cases: [{ n: 32, criterion: 1, title, steps: [['see', '新增']] }] }),
    /未覆盖/,
  )
  assert.throws(() =>
    getCases(v, { cases: [{ n: 32, criterion: 1, title, steps: [['read', 'design.md']] }] }),
  )
})
const html =
  '<!doctype html><html lang="zh"><meta charset="utf-8"><title>小账本</title><link rel="stylesheet" href="style.css"><body><main><h1>小账本</h1><label>金额 <input type="number" placeholder="金额"></label><button>记一笔</button><p>本月支出</p><strong>¥0.00</strong></main><script src="ledger.js"></script></body></html>'
const js = `const display=()=>document.querySelector("strong").textContent="¥"+Number(localStorage.getItem("amount")).toFixed(2);
document.querySelector("button").onclick=()=>{localStorage.setItem("amount",document.querySelector("input").value);display()};display();`
const css = `body{background:#f4f6f9;font:18px system-ui;color:#212631}main{margin:100px auto;background:#fff;width:410px;padding:42px;border-radius:24px;box-shadow:0 4px 12px #14264709}button{background:#0771ef;color:white;border:0}input,button{font:inherit;padding:10px 16px;border:1px solid #e3e7ef;border-radius:10px}input{width:175px}p{margin:36px 0 0;color:#555}strong{font-size:42px}`
const tasks = ['index.html', 'ledger.js', 'style.css'].map((f, i) => ({
  n: 32,
  title: ['新增账单表单', '保存并查询账单', '优化账单页面排版'][i],
  brief: '仅修改 ' + f + '。开发独有标记',
  files: [f],
  after: i === 2 ? [1] : [],
}))
const cases = [
  {
    n: 32,
    criterion: 1,
    title: '记一笔后刷新查询金额',
    steps: [['fill', '金额', '15.25'], ['click', '记一笔'], ['reload'], ['see', '¥15.25']],
  },
]
const checks = { 32: '新增 15.25 元并刷新后仍能看到 ¥15.25' }
const wireframe = {
  title: '本月账单',
  summary: '在首页记一笔并查看结果。',
  regions: [{ position: 'main', label: '快速记账', purpose: '记录金额，显示本月支出。' }],
  openQuestions: ['是否需要分类'],
}
const designDirection = '简洁的明细视图，醒目标出金额和主要操作。'
const designDraft = {
  name: '明细优先',
  summary: '中性色为主，突出支出金额和新增入口。',
  palette: { background: '#F5F6F8', surface: '#FFFFFF', text: '#18181B', accent: '#0867C8' },
  font: 'system',
  radius: 10,
  components: '金额右对齐，新增操作保持可见，输入失败时在金额附近说明原因。',
  art: '采用简洁的符号，保留账单信息的阅读空间。',
  openQuestions: [],
}
const confirmedDesign = readUIDesign(JSON.stringify(designDraft))
test('步骤按已登记需求、草图、UI 评审、开发推进，旧里程碑不会显示为已评审', () => {
  const summary = (v) => milestoneSteps(v).slice(0, 4).map(({ label, state }) => [label, state])
  assert.deepEqual(summary({ stage: 'prototyping' }), [
    ['需求', 'passed'], ['原型', 'active'], ['UI 设计', 'pending'], ['开发', 'pending'],
  ])
  assert.equal(milestoneSteps({ stage: 'design' }).find((t) => t.state === 'active').id, 'design')
  assert.equal(milestoneSteps({ stage: 'planning', uiApproved: true }).find((t) => t.state === 'active').id, 'develop')
  assert.equal(milestoneSteps({ stage: 'develop' }).find((t) => t.id === 'design').state, 'skipped')
  assert.equal(milestoneSteps({ stage: 'testing', drift: [32] })[0].state, 'active')
  assert.equal(milestoneSteps({ stage: 'released', uiApproved: true }).at(-1).state, 'passed')
})
test('UI 方案校验颜色、文本对比度和设计参数', () => {
  assert.throws(
    () => readUIDesign(JSON.stringify({ ...designDraft, palette: { ...designDraft.palette, text: '#FFFFFF' } })),
    /对比度/,
  )
  assert.throws(() => readUIDesign(JSON.stringify({ ...designDraft, radius: 99 })), /圆角/)
})
test('草图只接受固定区域，模型文字不能变成页面元素', () => {
  const raw = (fields) => JSON.stringify({ ...wireframe, ...fields })
  const main = wireframe.regions[0]
  assert.throws(() => readWireframe(raw({ css: 'body { color: red }' })), /静态草图/)
  assert.throws(() => readWireframe(raw({ regions: [main, main] })), /不同位置/)
  assert.throws(() => readWireframe(raw({ regions: [{ ...main, position: 'top' }] })), /主体区域/)
  assert.throws(() => readWireframe(raw({ regions: Array(6).fill(main) })), /最多五个功能区/)
  const html = renderWireframe(readWireframe(raw({ regions: [{ ...main, label: '<canvas>' }] })))
  assert.match(html, /&lt;canvas&gt;/)
  assert.doesNotMatch(html, /<(?:canvas|script)\b/i)
})
async function example(t, id, engine = 'dsh', bad = false) {
  const dir = join(root, 'repo-' + id)
  mkdirSync(dir)
  await git(dir, 'init', '-b', 'main')
  await git(dir, 'remote', 'add', 'origin', url + '.git')
  const fixture = {
    issues: [structuredClone(item)],
    milestones: [{ number: 1, title: 'v1.0.0', state: 'open' }],
    tags: [],
    releases: [],
  }
  const live = { url, name: r.full_name, branch: 'main', id, login: 'fixture' }
  const gh = { verify: async () => live, load: async () => structuredClone(fixture) }
  let active = 0,
    peak = 0
  const qa = []
  const chosen = engine === 'dsh' ? { provider: 'test-provider', id: 'project-model' } : undefined
  const models = {
    isolated: true,
    resolve: async (model) => model,
    text: async (prompt, input, signal, dir, options) => {
      assert.deepEqual(options.model, chosen)
      if (prompt === protoPrompt) return JSON.stringify(wireframe)
      if (prompt === uiDesignPrompt) {
        assert.equal(input.direction, designDirection)
        assert.deepEqual(input.wireframe, wireframe)
        assert.equal(input.requirements[0].body, item.body)
        return JSON.stringify(designDraft)
      }
      if (prompt === qaPrompt) {
        qa.push(JSON.stringify(input))
        return JSON.stringify({ cases })
      }
      if (prompt === planPrompt) {
        assert.deepEqual(input.wireframe, wireframe)
        assert.deepEqual(input.uiDesign, confirmedDesign)
        assert.doesNotMatch(JSON.stringify(input), /<html|<!doctype/i)
        return JSON.stringify({ tasks })
      }
      if (prompt === reviewPrompt) return JSON.stringify({ pass: true, summary: '账单在浏览器本地保存。' })
      throw Error('unexpected')
    },
    code: async (w, input, signal, record) => {
      assert.deepEqual(w.model, chosen)
      assert.match(input, /快速记账/)
      assert.match(input, /明细优先/)
      assert.doesNotMatch(input, /<html|<!doctype/i)
      active++
      peak = Math.max(active, peak)
      await record('fixture-' + w.run)
      await wait(300)
      const contents = [html, bad && w.attempt === 1 ? '// 缺少保存事件' : js, css]
      const revision = w.i === 1 ? '\n<!-- 修订 -->' : '\n/* 修订 */'
      writeFileSync(join(w.dir, w.files[0]), contents[w.i - 1] + (w.attempt > 1 ? revision : '') + '\n')
      active--
      return '已修改 ' + w.files[0]
    },
  }
  const e = new Engine({ github: gh, models })
  t.after(async () => {
    await e.stop()
    e.s.close()
  })
  const call = (op, obj = {}) => e.call({ pid: id, op, ...obj }, true)
  const read = () => e.state(id).v
  async function step() {
    await e.pump()
    await Promise.all([...e.jobs.values()].map((j) => j.promise))
  }
  async function drive(stage) {
    for (let n = 0; n < 18; n++) {
      const v = read()
      if (v.error || v.tasks.find((w) => w.error)) assert.fail(v.error || v.tasks.find((w) => w.error).error)
      if (v.stage === stage) return v
      await step()
    }
    assert.fail('未进入 ' + stage + '，当前 ' + read().stage)
  }
  await assert.rejects(e.call({ op: 'connect', url }), /本人/)
  await call('connect', { url, repoId: id, login: 'fixture', local: dir })
  const project = e.s.get(id)
  project.dialog = { turns: [{ id: 'confirmed', issue: 32, text: '整理需求', reply: '已登记。' }] }
  e.save(project)
  if (chosen) await call('selectModel', { model: chosen })
  await call('start', { m: 1, goal: '轻松记下每一笔开销', engine })
  await drive('prototype')
  await assert.rejects(call('designUI', { direction: designDirection }), /先确认原型/)
  await call('approve', { checks })
  assert.equal(read().stage, 'design')
  assert.equal((await call('chatRead')).nextStep.action, 'uiDesign')
  await assert.rejects(call('approveUI'), /先生成/)
  await step()
  assert.deepEqual(read().tasks, [])
  await call('designUI', { direction: designDirection })
  await drive('design')
  await step()
  assert.deepEqual(read().uiDesign, confirmedDesign)
  assert.equal(read().uiApproved, undefined)
  assert.deepEqual(read().tasks, [])
  assert.equal(qa.length, 0)
  await assert.rejects(e.call({ pid: id, op: 'approveUI' }), /本人/)
  await call('approveUI')
  await drive('develop')
  assert.equal(qa.length, 1)
  assert.doesNotMatch(qa[0], /开发独有标记|index.html|ledger.js|<html>|快速记账|是否需要分类|明细优先/)
  assert.match(readFileSync(join(read().dir, 'openspec/changes', read().slug, 'design.md'), 'utf8'), /已确认的 UI 设计：明细优先/)
  return { call, e, read, drive, dir, peak: () => peak, fixture, gh, step }
}

test('账本端到端：并行、Chrome 断言与截图、局部纠错、主分支保护与定版', async (t) => {
  const { call, e, read, drive, dir, peak, fixture } = await example(t, pid)
  const nextAction = async () => (await call('chatRead')).nextStep.action
  const v = await drive('acceptance')
  assert.equal(await nextAction(), 'accept')
  assert.equal(peak(), 2)
  assert.equal(new Set(v.tasks.map((w) => w.dir)).size, 3)
  assert.equal(v.report.pass, true)
  assert.match(await call('proof', { name: v.report.results[0].proof }), /^data:image\/png/)
  assert.equal(await head(dir), v.base)
  assert.equal(existsSync(join(dir, 'index.html')), false)
  await assert.rejects(call('accept', { sha: v.base }))
  await assert.rejects(e.call({ op: 'accept', pid, sha: v.sha }), /本人/)
  await call('accept', { sha: v.sha })
  assert.equal(await nextAction(), 'release')
  await call('correct', { i: 1, text: '调整表单', undo: true })
  assert.equal(await nextAction(), 'board')
  assert.equal(existsSync(join(read().dir, 'index.html')), false)
  assert.equal(existsSync(join(read().dir, 'ledger.js')), true)
  assert.deepEqual(
    read().tasks.map((x) => x.status),
    ['waiting', 'done', 'waiting'],
  )
  assert.equal(read().accepted, undefined)
  await assert.rejects(call('release', { sha: v.sha }))
  const v2 = await drive('acceptance')
  assert.notEqual(v.sha, v2.sha)
  assert.equal(v2.reports.length, 2)
  assert.equal(v2.tasks[1].tip, v.tasks[1].tip)
  await call('accept', { sha: v2.sha })
  fixture.issues[0].title = '验收后远端发生变更'
  await assert.rejects(call('release', { sha: v2.sha }), /验收/)
  assert.deepEqual(read().drift, [32])
  assert.equal(await nextAction(), 'decide')
  assert.equal(await head(dir), v.base)
  fixture.issues[0].title = title
  await call('sync')
  await call('continue')
  writeFileSync(join(dir, 'user.txt'), '用户文件')
  await assert.rejects(call('release', { sha: v2.sha }), /未提交/)
  assert.equal(readFileSync(join(dir, 'user.txt'), 'utf8'), '用户文件')
  rmSync(join(dir, 'user.txt'))
  await call('release', { sha: v2.sha })
  assert.equal(await nextAction(), 'issues')
  assert.match(readFileSync(join(dir, 'openspec/specs/issue-32/spec.md'), 'utf8'), /15.25/)
  assert.equal(await head(dir), v2.sha)
  assert.equal(await git(dir, 'rev-parse', 'v1.0.0'), v2.sha)
  assert.match(await git(dir, 'log', '--oneline'), /\(#32\)/)
  assert.equal(e.state(pid).history.length, 1)
  if (process.env.DSH_PRO_TEST_CAPTURE) {
    const state = e.state(pid)
    const proof = await call('proof', { name: state.v.report.results[0].proof })
    writeFileSync(process.env.DSH_PRO_TEST_CAPTURE, JSON.stringify({ state, proof }))
  }
})
test('不同项目争抢最后一个并发名额，不会串用仓库与执行编号', async (t) => {
  const left = await example(t, '224', 'manual')
  const right = await example(t, '225', 'manual')
  await Promise.all([left.call('claim', { i: 1 }), right.call('claim', { i: 1 })])
  const claims = await Promise.allSettled([left.call('claim', { i: 2 }), right.call('claim', { i: 2 })])
  assert.equal(claims.filter((x) => x.status === 'fulfilled').length, 1)
  const a = left.read().tasks[0],
    b = right.read().tasks[0]
  assert.notEqual(a.dir, b.dir)
  await assert.rejects(left.call('report', { i: 1, run: b.run, summary: '错误项目' }), /过期/)
  for (const project of [left, right]) {
    for (const w of project.read().tasks.filter((t) => t.status === 'manual')) {
      await project.call('retry', { i: w.i, release: true })
    }
    await project.call('pause')
  }
})
test('手动接力：重复领取、文件范围、晚到回传、幂等与权限撤回', async (t) => {
  const id = '110'
  const { call, read, e, gh, fixture, step } = await example(t, id, 'manual')
  const outcomes = await Promise.allSettled([call('claim', { i: 1 }), call('claim', { i: 1 })])
  assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1)
  const w = read().tasks[0]
  const cli = await promisify(execFile)(process.execPath, ['bin/ph.js', 'status', '--project', id, '--json'])
  assert.equal(JSON.parse(cli.stdout).work[0].status, 'manual')
  const ui = await promisify(execFile)(process.execPath, ['bin/ph.js', 'ui', 'show', '--project', id, '--json'])
  assert.equal(JSON.parse(ui.stdout).approved, true)
  assert.deepEqual(JSON.parse(ui.stdout).design, confirmedDesign)
  const report = { i: 1, run: w.run, summary: '完成' }
  writeFileSync(join(w.dir, 'index.html'), html)
  writeFileSync(join(w.dir, 'extra.js'), 'no')
  await git(w.dir, 'add', 'extra.js')
  await assert.rejects(call('report', report), /超出/)
  await git(w.dir, 'restore', '--staged', 'extra.js')
  rmSync(join(w.dir, 'extra.js'))
  await assert.rejects(call('report', { ...report, run: 'old' }))
  await call('report', report)
  await step()
  await call('report', report)
  assert.equal(read().tasks[0].status, 'done')
  fixture.issues[0].title = '变更'
  await call('sync')
  assert.deepEqual(read().drift, [32])
  await assert.rejects(call('claim', { i: 2 }))
  gh.verify = async () => {
    throw Error('无写权限')
  }
  await assert.rejects(call('sync'), /无写权限/)
  assert.ok(e.state(id).blocked)
})
test('错误候选不允许验收，保留失败截图与复测证据', async (t) => {
  const { drive, read, call, step } = await example(t, '113', 'dsh', true)
  await drive('testing')
  await step()
  const v = read()
  assert.equal(v.reports[0].pass, false)
  assert.equal(v.reports[0].results[0].pass, false)
  assert.equal(v.stage, 'develop')
  assert.equal(v.repairCount, 1)
  await assert.rejects(call('accept', { sha: v.sha }))
  const repaired = await drive('acceptance')
  assert.equal(repaired.reports.length, 2)
})
