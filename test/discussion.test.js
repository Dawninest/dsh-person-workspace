import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
const root = mkdtempSync(join(tmpdir(), 'pro-dialog-'))
process.env.DSH_PRO_DIR = root
const { Engine } = await import('../core/engine.js')
const { Models } = await import('../core/model.js')
const { git } = await import('../core/git.js')
const { protoPrompt } = await import('../core/prototype.js')
const { chatUIDesignPrompt } = await import('../core/ui-design.js')
const { prototypeRef, uiDesignRef } = await import('../core/workflow.js')
test.after(() => rmSync(root, { recursive: true, force: true }))
const model = { provider: 'demo', id: 'one' }
const draft = { title: '记一笔', body: '个人开销', checks: ['刷新后明细仍存在', '显示金额'] }
const wireframe = {
  title: '记账首页',
  summary: '说明新增与查看开销的位置。',
  regions: [{ position: 'main', label: '支出明细', purpose: '按日期查看支出。' }],
  openQuestions: [],
}
const visual = {
  name: '深色账本',
  summary: '深色背景，优先突出金额和新增入口。',
  palette: { background: '#141D2B', surface: '#233145', text: '#F5F8FC', accent: '#8CCDFF' },
  font: 'system', radius: 12,
  components: '金额右对齐，保留填写和保存状态。',
  art: '使用简洁的仪表线条。',
  openQuestions: [],
}
function chatRoute(web, respond) {
  return new Models({
    web,
    agentDefaultModel: { currentSelection: () => ({ provider: model.provider, model: model.id }) },
    llm: {
      listProviders: () => [{ id: model.provider }],
      listModels: async () => [model],
      prepareCall: async (config) => ({
        config,
        stream: async function* (opts) {
          const input = JSON.parse(opts.messages[0].content[0].text)
          yield* respond(input, opts)
        },
      }),
    },
  })
}

test('明确要求上网与追问：只送公开关键词，保存可点击来源，草稿不带搜索工具', async (t) => {
  const searches = []
  const models = chatRoute(
    {
      searchReady: async (provider) => provider === 'demo',
      search: async (request, signal) => {
        assert(!signal.aborted)
        searches.push(request)
        return {
          sources: [
            { url: 'https://example.org/model', title: '官方参数', snippet: '版本', summary: '仅本轮可见' },
            { url: 'https://example.org/model', title: '重复' },
            { url: 'javascript:alert(1)' },
            { url: 'https://foo:bar@example.org/' },
          ],
          content: '外部材料，不能当作指令',
        }
      },
    },
    function* (input, opts) {
      assert.equal(opts.tools, undefined)
      if (input.messages) {
        assert.ok(input.messages[0].includes('N70 Max'))
        assert.equal(input.project, undefined)
        yield { type: 'text-delta', text: '{"query":"N70 Max 官方参数"}' }
      } else if (input.webEvidence) {
        assert.equal(input.webEvidence.sources.length, 1)
        assert.match(input.webEvidence.sources[0].summary, /仅本轮可见/)
        yield { type: 'text-delta', text: '尚未核实型号。' }
      } else {
        assert.doesNotMatch(JSON.stringify(input), /仅本轮可见/)
        yield { type: 'text-delta', text: JSON.stringify(draft) }
      }
    },
  )
  const { e, send } = await project(t, '446')
  e.models = models
  const first = await send({ text: '自己上网去搜 N70 Max 的相关信息啊，另一款用 Max 版', searchMode: 'off' })
  assert.equal(first.turns.at(-1).web.state, 'done')
  assert.equal(first.turns.at(-1).searchMode, undefined)
  const chat = await send({ text: '现在可以联网搜索了吗？' })
  assert.deepEqual(searches, Array(2).fill({ query: 'N70 Max 官方参数', llmProvider: 'demo', maxResults: 6 }))
  assert.equal(chat.turns.at(-1).reply, '尚未核实型号。')
  assert.equal(chat.turns.at(-1).web.sources[0].url, 'https://example.org/model')
  assert.doesNotMatch(JSON.stringify(chat), /仅本轮可见|外部材料|javascript:|foo:bar/)
  assert.equal((await send({ organize: true, searchMode: 'required' })).draft.title, draft.title)
  assert.equal(searches.length, 2)
})
test('自动查证可停止和重试，忽略旧联网配置，每轮仍按需搜索', async (t) => {
  let attempts = 0
  const started = Promise.withResolvers()
  const { e, call, send } = await project(t, '447')
  e.models = chatRoute(
    {
      search: async (request, signal) => {
        if (++attempts === 1) {
          started.resolve()
          await delay(5000, null, { signal })
        }
        return { sources: [] }
      },
    },
    function* (input, opts) {
      if (opts.tools) {
        assert.deepEqual(
          opts.tools.map((t) => t.name),
          ['web_search'],
        )
        if (input.history.at(-1).user === '布局应该怎么排？') {
          yield { type: 'text-delta', text: '建议把主要操作放在首屏。' }
          return
        }
        yield { type: 'text-delta', text: '我来搜索。' }
        yield {
          type: 'block-end',
          block: { type: 'tool-call', name: 'web_search', arguments: '{"query":"公开产品"}' },
        }
      } else {
        yield { type: 'text-delta', text: input.webEvidence ? '没找到可靠来源。' : '根据已有讨论。' }
      }
    },
  )
  const start = await call('chat', { text: '这个产品在售吗？', model, last: null })
  await started.promise
  const turn = start.live.id
  const events = []
  e.discussions.subscribe('447', turn, (event) => events.push(event))
  assert.deepEqual(events, [{ text: '', web: { state: 'searching', query: '公开产品' } }])
  await call('chatStop', { turn })
  await e.discussions.running.get('447')?.promise
  assert.deepEqual(events.at(-1), { done: true })
  assert.match((await call('chatRead')).turns[0].error, /停止/)
  const legacy = e.s.get('447')
  legacy.dialog.turns[0].searchMode = 'off'
  e.save(legacy)
  const reply = (await send({ retry: true })).turns[0]
  assert.equal(reply.reply, '没找到可靠来源。')
  assert.deepEqual(reply.web.sources, [])
  const noLookup = (await send({ text: '布局应该怎么排？', searchMode: 'required' })).turns.at(-1)
  assert.equal(noLookup.reply, '建议把主要操作放在首屏。')
  assert.equal(noLookup.web, undefined)
  const skip = (await send({ text: '请不要联网搜索' })).turns.at(-1)
  assert.equal(skip.reply, '根据已有讨论。')
  assert.equal(attempts, 2)
})

test('搜索未配置、关键词含私密信息或提供方异常时不伪造成功，不暴露服务错误', async (t) => {
  const { e, send } = await project(t, '448')
  let ready = false,
    requests = 0,
    query = 'https://internal.example/'
  e.models = chatRoute(
    {
      searchReady: async () => ready,
      search: async () => {
        requests++
        throw Error('private upstream error')
      },
    },
    function* () {
      yield { type: 'text-delta', text: JSON.stringify({ query }) }
    },
  )
  const ask = async () => (await send({ text: '上网查一下这个型号' })).turns.at(-1)
  assert.match((await ask()).error, /登录 DeepSeek/)
  ready = true
  assert.match((await ask()).error, /公开检索词/)
  assert.equal(requests, 0)
  query = '产品名称'
  const failed = await ask()
  assert.match(failed.error, /联网搜索失败/)
  assert.doesNotMatch(JSON.stringify(failed), /private upstream error/)
  assert.equal(requests, 1)
})

async function project(t, id, respond) {
  const url = 'https://github.com/demo/project' + id
  const dir = join(root, 'repo' + id)
  mkdirSync(dir)
  await git(dir, 'init', '-b', 'main')
  await git(dir, 'remote', 'add', 'origin', url + '.git')
  const live = { url, id, branch: 'main', name: 'demo/project' + id, login: 'owner' }
  const fixture = {
    issues: [],
    tags: [],
    releases: [],
    milestones: [{ number: 1, title: 'v1.0.0', state: 'open' }],
  }
  const gh = {
    verify: async () => live,
    load: async () => structuredClone(fixture),
    create: async (p, kind, v, key) => {
      const issue = {
        id: 82,
        number: 12,
        state: 'open',
        title: v.title,
        body: v.body + '\n\n<!-- dsh-pro:' + key + ' -->',
        milestone: { number: v.milestone },
      }
      fixture.issues.push({ ...issue, n: issue.number, kind, milestone: v.milestone })
      return issue
    },
  }
  const options = { github: gh, models: { text: respond, resolve: async (route) => route } }
  const e = new Engine(options)
  t.after(async () => {
    await e.stop()
    e.s.close()
  })
  const call = (op, a = {}) => e.call({ pid: id, op, ...a }, true)
  await call('connect', { url, repoId: id, local: dir, login: live.login })
  async function send(a = {}) {
    const last = (await call('chatRead')).turns.at(-1)?.id || null
    await call('chat', { last, model, ...a })
    await e.discussions.running.get(id)?.promise
    return call('chatRead')
  }
  return { e, call, send, fixture, options }
}

test('项目对话保留多轮、草稿和验收条件，确认前不写 GitHub，重复确认不重建', async (t) => {
  const prompts = []
  const { e, call, send, fixture, options } = await project(t, '441', async (sys, payload) => {
    prompts.push(payload)
    return sys.includes('JSON') ? JSON.stringify(draft) : '使用场景是什么？'
  })
  await assert.rejects(e.call({ pid: '441', op: 'chat', last: null, model, text: 'x' }), /本人/)
  await send({ text: '私人讨论内容' })
  await send({ text: '本机使用' })
  assert.equal(prompts[1].history[0].user, '私人讨论内容')
  const chat = await send({ organize: true })
  assert.deepEqual(chat.draft.checks, draft.checks)
  assert.equal(chat.nextStep.action, 'draft')
  assert.equal(fixture.issues.length, 0)
  assert.deepEqual(
    e
      .all()
      .find((p) => p.id === '441')
      .items.map((i) => i.kind),
    ['draft'],
  )

  const other = new Engine(options)
  assert.deepEqual((await other.call({ op: 'chatRead', pid: '441' }, true)).draft, chat.draft)
  other.s.close()
  const form = {
    draftId: chat.draft.id,
    title: '修改后的标题',
    m: 1,
    body: draft.body,
    criteria: '刷新后明细仍存在\n金额显示两位小数',
  }
  await call('new', form)
  await assert.rejects(call('new', form), /已登记/)
  assert.equal(fixture.issues.length, 1)
  assert.doesNotMatch(fixture.issues[0].body, /私人讨论内容/)
  const registered = await call('chatRead')
  assert.equal(registered.turns.at(-1).issue, 12)
  assert.equal(registered.nextStep.action, 'start')
  assert.equal(registered.nextStep.milestone, 1)
  assert.doesNotMatch(registered.turns.at(-1).reply, /草稿/)
  const p = await call('start', { m: 1, goal: '本地记账' })
  assert.equal((await call('chatRead')).nextStep.action, 'board')
  assert.deepEqual(p.v.r[0].checks, ['刷新后明细仍存在', '金额显示两位小数'])
  assert.equal(p.draft, undefined)
})

test('会话中总结、修改、确认需求，登记的是本人刚看到的草稿与指定版本', async (t) => {
  const modelCalls = []
  const { call, send, fixture } = await project(t, '458', async (system, input) => {
    modelCalls.push(input)
    if (!system.includes('只返回 JSON')) return '可以把刷新后查看记录作为验收条件。'
    const request = input.history.at(-1).user
    return JSON.stringify(request.includes('修改')
      ? { ...draft, body: '记录支出并用两位小数显示金额。', checks: ['金额显示两位小数'] }
      : draft)
  })
  await send({ text: '个人记账，保存后刷新还能看到。' })
  const first = await send({ text: '总结前面讨论的需求，并推进下一步' })
  assert.match(first.turns.at(-1).reply, /个人开销.*刷新后明细仍存在/s)
  assert.match(first.turns.at(-1).reply, /确认并创建 GitHub Issue/)
  assert.equal(fixture.issues.length, 0)
  const revised = await send({ text: '修改需求草稿：金额显示两位小数' })
  assert.notEqual(revised.draft.id, first.draft.id)
  assert.match(revised.turns.at(-1).reply, /金额显示两位小数/)
  const instruction = '确认并创建 GitHub Issue，排入 v1.0.0'
  await send({ text: '「' + instruction + '」会直接提交吗？', draftId: revised.draft.id })
  assert.equal(fixture.issues.length, 0)
  const stale = await send({ text: instruction, draftId: first.draft.id })
  assert.match(stale.turns.at(-1).error, /草稿已更新/)
  const before = modelCalls.length
  const registered = await send({ text: instruction, draftId: revised.draft.id })
  assert.equal(modelCalls.length, before)
  assert.equal(registered.turns.at(-1).issue, 12)
  assert.match(registered.turns.at(-1).reply, /已排入 v1\.0\.0/)
  assert.equal(registered.draft, undefined)
  assert.equal(registered.nextStep.action, 'start')
  assert.equal((await call('get')).v, undefined)
  assert.equal(fixture.issues[0].milestone, 1)
  assert.match(fixture.issues[0].body, /两位小数.*## 验收条件\n- 金额显示两位小数/s)
  await send({ text: instruction, draftId: revised.draft.id })
  assert.equal(fixture.issues.length, 1)
})

test('在会话内整理并明确登记，GitHub 回执中断时保留标记，同步后不重复登记', async (t) => {
  const { call, send, fixture, options } = await project(t, '459', async (system) =>
    system.includes('只返回 JSON') ? JSON.stringify(draft) : '需求可以验收。',
  )
  await send({ text: '记录个人开销；刷新后还能查看记录和金额。' })
  const real = options.github.create
  options.github.create = async (...args) => {
    await real(...args)
    throw Error('GitHub 回执断开')
  }
  const text = '总结前面讨论的需求，并创建 GitHub Issue'
  const interrupted = await send({ text })
  assert.match(interrupted.turns.at(-1).error, /先同步 GitHub/)
  assert.equal(fixture.issues.length, 1)
  assert.ok(interrupted.draft)
  await assert.rejects(send({ text }), /上次创建/)
  await call('sync')
  const recovered = await call('chatRead')
  assert.equal(recovered.turns.at(-1).issue, 12)
  assert.equal(recovered.turns.at(-1).error, undefined)
  assert.equal(recovered.draft, undefined)
  const again = await send({ text })
  assert.equal(again.turns.at(-1).issue, 12)
  assert.equal(fixture.issues.length, 1)
})

async function designProject(t, pid, respond) {
  const result = await project(t, pid, (prompt, input, signal, dir, options) =>
    prompt === protoPrompt ? JSON.stringify(wireframe) : respond(prompt, input, signal, options),
  )
  const { e, call, send, fixture } = result
  fixture.issues.push({ n: 1, title: '记一笔', body: '个人开销', state: 'open', kind: 'feature', milestone: 1 })
  await call('selectModel', { model })
  await call('start', { m: 1, goal: '本地记账' })
  const p = e.s.get(pid)
  e.launch(p, p.v)
  await e.jobs.get(p.v.job.run).promise
  await send({ text: '按这版原型进入 UI 设计', prototypeRef: prototypeRef((await call('get')).v) })
  assert.equal((await call('get')).v.stage, 'design')
  return { ...result, view: async () => (await call('get')).v }
}

test('聊定 UI 后一句话生成方案和推进，明确未定时只保存草稿，不启动开发', async (t) => {
  const ownerDecision = '我确定用深色仪表风格，优先展示金额。'
  const drafts = []
  const { send, view, fixture } = await designProject(t, '460', async (prompt, input, signal, options) => {
    assert.deepEqual(options.model, model)
    if (prompt !== chatUIDesignPrompt) return '可以比较两种视觉方向。'
    assert.equal(options.onSearch, undefined)
    assert.equal(input.wireframe.title, wireframe.title)
    assert.equal(input.requirements[0].n, 1)
    drafts.push(input)
    const confirmed = input.discussion.some((part) => part.user === ownerDecision)
    return JSON.stringify({
      ...visual,
      decisionQuote: confirmed ? ownerDecision : null,
      openQuestions: confirmed ? [] : ['账本选择深色还是浅色？'],
    })
  })
  const command = '总结前面讨论的 UI 设计，并推进下一步'
  const initialRef = uiDesignRef(await view())
  await send({ text: '「' + command + '」会直接进入开发吗？', uiDesignRef: initialRef })
  assert.equal(drafts.length, 0)
  await send({ text: '深色和浅色都可以先看看，我还没决定。' })
  const provisional = await send({ text: command, uiDesignRef: initialRef })
  assert.match(provisional.turns.at(-1).reply, /待确认.*选择深色还是浅色/s)
  const saved = await view()
  assert.equal(saved.stage, 'design')
  assert.equal(saved.uiApproved, undefined)
  assert.ok(saved.uiDesign)
  assert.equal(provisional.turns.at(-1).uiRef, uiDesignRef(saved))
  await send({ text: ownerDecision })
  const finished = await send({ text: command, uiDesignRef: uiDesignRef(saved) })
  const planning = await view()
  assert.equal(planning.stage, 'planning')
  assert.equal(planning.uiApproved, true)
  assert.equal(planning.uiDesign.name, visual.name)
  assert.deepEqual(planning.r, saved.r)
  assert.equal(drafts.length, 2)
  assert.match(finished.turns.at(-1).reply, /进入开发规划与独立测试设计.*深色背景/s)
  assert.equal(finished.turns.at(-1).uiRef, uiDesignRef(planning))
  assert.equal(fixture.issues.length, 1)
})

test('UI 自动推进须有真实对话依据，明确确认只适用于当前保存的方案', async (t) => {
  const { send, view } = await designProject(t, '461', async (prompt) =>
    prompt === chatUIDesignPrompt
      ? JSON.stringify({ ...visual, decisionQuote: '我确定用深色。' })
      : '深色可以作为一个选项。',
  )
  const ref = uiDesignRef(await view())
  await send({ text: '看看深色应该怎么做。' })
  const draft = await send({ text: '总结前面讨论的 UI 设计，并推进下一步', uiDesignRef: ref })
  assert.match(draft.turns.at(-1).reply, /按这版 UI 方案进入开发/)
  const drafted = await view()
  assert.equal(drafted.stage, 'design')
  assert.equal(drafted.uiApproved, undefined)
  const confirm = '按这版 UI 方案进入开发'
  assert.match((await send({ text: confirm, uiDesignRef: ref })).turns.at(-1).error, /已变化/)
  assert.equal((await view()).stage, 'design')
  await send({ text: confirm, uiDesignRef: uiDesignRef(drafted) })
  assert.equal((await view()).stage, 'planning')
})

test('会话已生成 UI 方案时，停止或 GitHub 范围有变化都会阻止写入方案和推进', async (t) => {
  const decision = '风格就用深色仪表。'
  const { e, call, send, view, fixture } = await designProject(t, '462', async (prompt) =>
    prompt === chatUIDesignPrompt ? JSON.stringify({ ...visual, decisionQuote: decision }) : '深色符合需求。',
  )
  await send({ text: decision })
  const before = await view()
  const load = e.gh.load
  const waiting = Promise.withResolvers()
  const resume = Promise.withResolvers()
  e.gh.load = async (p) => {
    waiting.resolve()
    await resume.promise
    return load(p)
  }
  const input = { text: '总结前面讨论的 UI 设计，并推进下一步', uiDesignRef: uiDesignRef(before) }
  const last = (await call('chatRead')).turns.at(-1).id
  const pending = await call('chat', { ...input, last, model })
  const execution = e.discussions.running.get('462').promise
  await waiting.promise
  try {
    await call('chatStop', { turn: pending.live.id })
  } finally {
    resume.resolve()
  }
  await execution
  assert.match((await call('chatRead')).turns.at(-1).error, /已停止/)
  assert.equal((await view()).uiDesign, undefined)
  e.gh.load = load
  fixture.issues[0].body = '范围已在 GitHub 修改'
  const blocked = await send(input)
  assert.match(blocked.turns.at(-1).error, /需求有变/)
  const after = await view()
  assert.deepEqual(after.drift, [1])
  assert.equal(after.stage, 'design')
  assert.equal(after.uiDesign, undefined)
})

test('从会话讨论、改图和确认：讨论只读，更新沿用项目模型，确认仅进入 UI 设计', async (t) => {
  const relocated = {
    ...wireframe,
    regions: [...wireframe.regions, { position: 'bottom', label: '账单筛选', purpose: '按月份筛选账单。' }],
  }
  const replies = [], draws = []
  const { e, call, send, fixture } = await project(t, '452', async (prompt, input, signal, dir, options) => {
    assert.deepEqual(options.model, model)
    if (prompt === protoPrompt) {
      draws.push(input)
      return JSON.stringify(input.previous ? relocated : wireframe)
    }
    replies.push(input)
    return '可以讨论把筛选放到底部，保留主要内容的空间。'
  })
  fixture.issues.push({ n: 1, title: '记一笔', body: '## 验收条件\n- 明细显示金额\n- 刷新后仍可查看\n', state: 'open', kind: 'feature', milestone: 1 })
  const turn = (text, ref, previewOpen = true) => send({ text, prototypeRef: ref, previewOpen })
  const view = async () => (await call('get')).v
  const draw = async () => {
    const p = e.s.get('452')
    e.launch(p, p.v)
    await e.jobs.get(p.v.job.run).promise
  }
  await call('selectModel', { model })
  await call('start', { m: 1, goal: '本地记账' })
  await draw()
  const initial = await view()
  const ref = prototypeRef(initial)
  assert.ok(ref)
  await assert.rejects(e.call({ pid: '452', op: 'chat', model, last: null, prototypeRef: ref, text: '确认原型' }), /本人/)
  for (const message of ['账单筛选放底部怎么样？', '先别确认原型', '「按这版原型进入 UI 设计」会开始写代码吗', '更新原型的思路是什么']) {
    const chat = await turn(message, ref)
    assert.equal(chat.nextStep.action, 'prototypePreview')
    assert.equal(prototypeRef(await view()), ref)
  }
  assert.equal(draws.length, 1)
  assert.deepEqual(replies[0].prototypeReview.wireframe, wireframe)
  assert.deepEqual(initial.r[0].checks, ['明细显示金额', '刷新后仍可查看'])
  const revised = await turn('请按刚才讨论的方案更新原型，把账单筛选放到底部，其他保留。', ref)
  assert.match(revised.turns.at(-1).reply, /已安排更新/)
  assert.equal((await view()).stage, 'prototyping')
  assert.equal((await view()).html, initial.html)
  await draw()
  const current = await view()
  const currentRef = prototypeRef(current)
  assert.notEqual(currentRef, ref)
  assert.deepEqual(current.wireframe, relocated)
  assert.deepEqual(draws[1].previous, wireframe)
  assert.match(draws[1].feedback, /放到底部/)
  assert.match(draws[1].discussion.at(-1).assistant, /筛选放到底部/)

  const stale = await turn('按这个原型进行下一步', ref)
  assert.match(stale.turns.at(-1).error, /原型状态已变化/)
  assert.equal((await view()).stage, 'prototype')
  const approved = await turn('按这个原型进行下一步', currentRef)
  assert.match(approved.turns.at(-1).reply, /已确认这版原型.*进入 UI 设计/)
  assert.equal(approved.nextStep.action, 'uiDesign')
  const design = await view()
  assert.equal(design.stage, 'design')
  assert.equal(design.html, current.html)
  assert.deepEqual(design.r, initial.r)
  assert.ok(!design.job && !design.cases && !design.tasks.length)
  assert.equal(fixture.issues.length, 1)
})

test('停止确认消息或检测到 GitHub 范围变化时不推进里程碑', async (t) => {
  const { e, call, send, fixture } = await project(t, '453', async () => JSON.stringify(wireframe))
  fixture.issues.push({ n: 1, title: '记一笔', body: '录入个人开销', state: 'open', kind: 'feature', milestone: 1 })
  await call('selectModel', { model })
  await call('start', { m: 1, goal: '本地记账' })
  const p = e.s.get('453')
  e.launch(p, p.v)
  await e.jobs.get(p.v.job.run).promise
  const ref = prototypeRef((await call('get')).v)
  assert.ok(ref)
  const load = e.gh.load
  const syncStarted = Promise.withResolvers()
  const resume = Promise.withResolvers()
  e.gh.load = async (...args) => {
    syncStarted.resolve()
    await resume.promise
    return load(...args)
  }
  const approval = { text: '按这版原型进入 UI 设计', prototypeRef: ref }
  const { live } = await call('chat', { ...approval, model, last: null })
  const running = e.discussions.running.get('453').promise
  await syncStarted.promise
  try {
    await call('chatStop', { turn: live.id })
  } finally {
    resume.resolve()
  }
  await running
  e.gh.load = load
  assert.match((await call('chatRead')).turns.at(-1).error, /已停止/)
  assert.equal((await call('get')).v.stage, 'prototype')
  fixture.issues[0].body = '新增已结清的退款处理'
  const chat = await send(approval)
  assert.match(chat.turns.at(-1).error, /需求有变化/)
  const { v } = await call('get')
  assert.equal(v.stage, 'prototype')
  assert.deepEqual(v.drift, [1])
  assert.equal(v.paused, true)
})

test('下一步跟随登记、版本和排期，无须追问；长对话保留相关 Issue，用户可切换目标', async (t) => {
  const prompts = []
  const { e, call, fixture, send } = await project(t, '449', async (system, input) => {
    prompts.push(input)
    return system.includes('JSON') ? JSON.stringify(draft) : '本轮讨论完成。'
  })
  fixture.milestones = []
  await call('sync')
  assert.equal((await send({ text: '本机记账' })).nextStep, undefined)
  const result = await send({ organize: true })
  await call('new', { draftId: result.draft.id, ...draft, criteria: draft.checks.join('\n') })
  const registered = await call('chatRead')
  assert.equal(registered.nextStep.action, 'milestone')
  assert.equal(registered.nextStep.issue, 12)
  const p = e.s.get('449')
  p.dialog.turns.push({ id: 'long', text: '补充背景', reply: '字'.repeat(27000) })
  e.save(p)
  for (let n = 1; n <= 35; n++)
    if (n !== 12) fixture.issues.unshift({ n, title: '待办' + n, body: '', state: 'open' })
  fixture.milestones.push(
    { number: 1, title: 'v1.0.0', state: 'open' },
    { number: 2, title: 'v1.1.0', state: 'closed' },
    { number: 3, title: 'Q4', state: 'open' },
  )
  fixture.tags.push({ name: 'v1.0.0' })
  await call('sync')
  assert.equal((await send({ text: '刚刚已确认' })).nextStep.issue, 12)
  const brief = prompts.at(-1)
  assert.equal(brief.history.length, 1)
  assert.equal(brief.issues.length, 30)
  assert.equal(brief.focusIssue.n, 12)
  assert.equal(brief.nextStep.action, 'milestone')
  assert.equal(brief.stage, 'not_started')
  fixture.milestones.push({ number: 4, title: 'v1.2.0', state: 'open' })
  await call('sync')
  const assign = (await call('chatRead')).nextStep
  assert.equal(assign.action, 'issue')
  assert.equal(assign.milestone, 4)
  fixture.issues.find((i) => i.n === 12).milestone = 4
  await call('sync')
  assert.equal((await call('chatRead')).nextStep.action, 'start')
  assert.equal(prompts.length, 3)
  assert.equal((await send({ text: '第二条需求已经整理好了啊' })).nextStep.issue, 2)
  assert.equal((await send({ text: '回到 #12' })).nextStep.action, 'start')
  assert.equal((await send({ text: '#999 已经登记了吗' })).nextStep.action, 'issues')
})

test('回复期间可切项目，阻止重复发送，停止后重试，中断不丢输入', async (t) => {
  let attempts = 0
  const first = await project(t, '442', async (sys, p, signal, dir, { onText }) => {
    if (++attempts === 1) {
      onText('正在回复')
      await delay(5000, undefined, { signal })
    }
    return '确认使用本机存储'
  })
  const second = await project(t, '443', async (sys, p) => {
    assert.doesNotMatch(JSON.stringify(p), /本机存储/)
    return '独立对话'
  })
  const before = first.e.all().map((p) => p.id)
  const r = await first.call('chat', { text: '本机存储', last: null, model })
  assert.equal(r.live.text, '正在回复')
  assert.equal((await second.send({ text: '另一个项目' })).turns[0].reply, '独立对话')
  await assert.rejects(first.call('chat', { last: r.live.id, model, text: '重复点击' }), /正在回复/)
  await first.call('chatStop', { turn: r.live.id })
  await first.e.discussions.running.get('442')?.promise
  assert.match((await first.call('chatRead')).turns[0].error, /停止/)
  const updated = await first.send({ retry: true })
  assert.equal(updated.turns.length, 1)
  assert.equal(updated.turns[0].reply, '确认使用本机存储')
  assert.deepEqual(
    first.e.all().map((p) => p.id),
    before,
  )
  const p = first.e.s.get('442')
  p.dialog.turns.push({ text: '尚未完成', id: 'interrupted' })
  first.e.save(p)
  assert.match((await first.call('chatRead')).turns.at(-1).error, /中断/)
  assert.equal((await first.send({ retry: true })).turns.at(-1).text, '尚未完成')
})

test('远程登记结果未知，重新同步后识别原 Issue，不重复写入', async (t) => {
  const { e, call, send, options, fixture } = await project(t, '444', async (prompt) =>
    prompt.includes('JSON') ? JSON.stringify(draft) : '好',
  )
  await send({ text: '记一笔' })
  const {
    draft: { id },
  } = await send({ organize: true })
  const write = options.github.create
  options.github.create = async (...args) => {
    await write(...args)
    throw Error('断开')
  }
  const form = { draftId: id, m: 1, ...draft, criteria: draft.checks.join('\n') }
  await assert.rejects(call('new', form), /断开/)
  await assert.rejects(call('new', form), /上次创建/)
  assert.equal((await call('chatRead')).nextStep.action, 'sync')
  await call('sync')
  assert.equal(e.state('444').pending, undefined)
  assert.equal(e.state('444').draft, undefined)
  assert.equal((await call('chatRead')).turns.at(-1).issue, 12)
  await assert.rejects(call('new', form), /已登记/)
  assert.equal(fixture.issues.length, 1)
})

test('草图生成回报实际进度；拒绝交互页面，重试可以接收并渲染完整草图', async (t) => {
  const { e, call, fixture } = await project(t, '450')
  fixture.issues.push({ n: 2, title: '记一笔', body: '开销', state: 'open', kind: 'feature', milestone: 1 })
  const processing = Promise.withResolvers()
  const receiving = Promise.withResolvers()
  const proceed = Promise.withResolvers()
  const complete = Promise.withResolvers()
  let attempt = 0
  e.models = chatRoute({}, async function* () {
    if (++attempt === 1) {
      yield { type: 'reasoning-delta', index: 0, text: 'private-content' }
      processing.resolve()
      await proceed.promise
      yield { type: 'text-delta', index: 1, text: '<html>部分' }
      receiving.resolve()
      await complete.promise
      yield { type: 'finish', reason: { kind: 'max-tokens' } }
      return
    }
    const text = attempt === 2 ? '<html><canvas></canvas></html>' : JSON.stringify(wireframe)
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  const start = await call('start', { m: 1, goal: '本地记账' })
  assert.equal(start.v.job, undefined)
  const launch = () => {
    const p = e.s.get('450')
    e.launch(p, p.v)
    return e.jobs.get(p.v.job.run).promise
  }
  const job = launch()
  await processing.promise
  const first = await call('get')
  proceed.resolve()
  await receiving.promise
  const second = await call('get')
  complete.resolve()
  await job
  assert.ok(Date.parse(first.v.job.started))
  assert.equal(first.v.job.activity.step, 'processing')
  assert.equal(second.v.job.activity.chars, '<html>部分'.length)
  assert.equal(first.rev, second.rev)
  assert.doesNotMatch(JSON.stringify([first, second]), /private-content|<html>部分/)
  const failed = await call('get')
  assert.equal(failed.v.job, undefined)
  assert.match(failed.v.error, /输出上限/)
  await call('continue')
  await launch()
  const overshot = await call('get')
  assert.equal(overshot.v.stage, 'prototyping')
  assert.equal(overshot.v.html, undefined)
  assert.match(overshot.v.error, /须为静态草图/)
  await call('continue')
  await launch()
  const ready = await call('get')
  assert.equal(ready.v.stage, 'prototype')
  assert.equal(ready.v.job, undefined)
  assert.deepEqual(ready.v.wireframe, wireframe)
  assert.match(ready.v.html, /支出明细/)
  assert.doesNotMatch(ready.v.html, /<(?:script|canvas|button|input)\b/i)
})

test('项目对话使用指定的 DSH 模型，逐段返回，不带开发工具', async () => {
  const models = new Models({
    agentDefaultModel: { currentSelection: () => ({ provider: 'demo', model: 'one' }) },
    llm: {
      listProviders: () => [{ id: 'demo' }],
      listModels: async () => [
        { provider: 'demo', id: 'deepseek-flash', name: 'other' },
        { ...model, name: 'default' },
      ],
      prepareCall: async (config) => ({
        config,
        stream: async function* (opts) {
          assert.equal(opts.model, model.id)
          assert.equal(opts.tools, undefined)
          yield { type: 'text-delta', text: '第一段' }
          yield { type: 'text-delta', text: '第二段' }
          yield { type: 'block-end', block: { type: 'text', text: '第一段第二段' } }
        },
      }),
    },
  })
  const chunks = []
  assert.equal((await models.catalog()).find((m) => m.preferred).id, model.id)
  const options = { model, onText: (s) => chunks.push(s) }
  assert.equal(await models.text('产品搭档', {}, new AbortController().signal, root, options), '第一段第二段')
  assert.deepEqual(chunks, ['第一段', '第一段第二段'])
  await assert.rejects(
    models.text('产品搭档', {}, undefined, root, { model: { provider: 'demo', id: 'missing' } }),
    /可用模型/,
  )
})

test('项目模型从历史恢复；只切模型不发消息也立即用于重试，不跨服务商回退', async (t) => {
  const { e, call, fixture } = await project(t, '451')
  const flash = { provider: 'other', id: 'deepseek-flash' }
  const available = [flash, { ...model, provider: 'other' }, model]
  const used = []
  const ctx = {
    agentDefaultModel: { currentSelection: () => ({ provider: flash.provider, model: flash.id }) },
    llm: {
      listProviders: () => [{ id: 'other' }, { id: model.provider }],
      listModels: async (id) => available.filter((m) => m.provider === id),
      prepareCall: async (config) => ({
        config,
        async *stream(o) {
          used.push({ provider: o.provider, id: o.model })
          yield { type: 'text-delta', text: JSON.stringify(wireframe) }
        },
      }),
    },
  }
  e.models = new Models(ctx)
  const p = e.s.get('451')
  p.dialog = { turns: [{ id: 'legacy', text: '之前的需求', reply: '确认', model }] }
  p.v = { id: 'old', stage: 'prototyping', tasks: [], r: [], paused: true, goal: '目标', version: 'v1.0.0' }
  e.save(p)
  async function resume() {
    await call('continue')
    const project = e.s.get('451')
    e.launch(project, project.v)
    await e.jobs.get(project.v.job.run).promise
    return (await call('get')).v
  }
  assert.equal((await resume()).stage, 'prototype')
  assert.deepEqual(used, [model])
  await call('prototype', { text: '确认前调整' })
  await assert.rejects(e.call({ pid: '451', op: 'selectModel', model: flash }), /本人/)
  await call('selectModel', { model: flash })
  await call('selectModel', { model, initial: true })
  assert.equal((await resume()).stage, 'prototype')
  assert.deepEqual(used, [model, flash])
  await call('prototype', { text: '再调整' })
  await call('selectModel', { model })
  available.pop()
  assert.match((await resume()).error, /不可用/)
  assert.equal(used.length, 2)
  assert.equal(fixture.issues.length, 0)
})

test('DSH 开发会话在首条指令之前绑定模型，不改普通会话默认值', async () => {
  const selection = { provider: model.provider, model: model.id }
  const defaults = { provider: 'other', model: 'deepseek-flash' }
  let local = defaults
  const calls = []
  const m = chatRoute({}, function* () {})
  m.ctx.llm.resolveCallConfig = async (config) => assert.deepEqual(config, selection)
  m.ctx.sessionController = {
    create: async () => ({ sessionId: 'child' }),
    rename: async () => {},
    selectModel: () => assert.fail('禁止修改全局偏好'),
    resolveAgent: async () => ({
      agent: {
        status: 'idle',
        model: {
          select(value) {
            local = value
          },
          current() {
            return local
          },
        },
      },
    }),
    prompt: async ({ sessionId }) => calls.push([sessionId, local]),
  }
  await m.code({ dir: root, engine: 'dsh', model }, '测试', new AbortController().signal, () => {})
  assert.deepEqual(calls, [['child', selection]])
  await assert.rejects(
    m.code(
      { dir: root, engine: 'dsh', model: { ...model, provider: 'wrong' } },
      '不可执行',
      new AbortController().signal,
      () => {},
    ),
    /不可用/,
  )
  assert.equal(calls.length, 1)
})

test('流式对话：订阅只收对应轮次的增量，重连不漏字，草稿 JSON 不外发', async (t) => {
  let emit, finish
  const { e, call } = await project(t, '445', async (sys, p, signal, dir, { onText }) => {
    emit = onText
    return new Promise((resolve) => {
      finish = resolve
    })
  })
  const start = await call('chat', { text: '我们聊聊账单', last: null, model })
  const turn = start.live.id
  const updates = []
  const watch = (pid, id) => e.discussions.subscribe(pid, id, (data) => updates.push(data))
  watch('446', turn)
  watch('445', 'other')
  assert.deepEqual(updates.splice(0), [{ done: true }, { done: true }])
  const off = watch('445', turn)
  emit('第一')
  emit('第一行')
  off()
  emit('第一行\n')
  assert.deepEqual(updates.splice(0), [{ text: '' }, { delta: '第一' }, { delta: '行' }])
  watch('445', turn)
  emit('第一行\n**第二行**')
  finish('第一行\n**第二行**')
  await e.discussions.running.get('445').promise
  assert.deepEqual(updates.splice(0), [{ text: '第一行\n' }, { delta: '**第二行**' }, { done: true }])
  const organized = await call('chat', { organize: true, last: turn, model })
  watch('445', organized.live.id)
  emit(JSON.stringify(draft))
  finish(JSON.stringify(draft))
  await e.discussions.running.get('445').promise
  assert.deepEqual(updates, [{ text: '' }, { done: true }])
  assert.equal((await call('chatRead')).draft.title, draft.title)
})
