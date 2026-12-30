// The product manager and the engine must agree on what can actually start.
export const isVersion = (s) => /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(s)
export const versionTaken = (p, title) =>
  p.history.some((h) => h.version === title) || p.tags.some((t) => t.name === title)
export const ready = (w, v) =>
  w.status === 'waiting' && w.after.every((i) => v.tasks[i - 1]?.status === 'done')

// Unrelated changes such as chatting and GitHub polling bump p.rev. Bind a
// chat review to the specific sketch and milestone revision the user saw.
export const prototypeRef = (v) =>
  v?.stage === 'prototype' && v.html ? [v.id, v.revision, v.sketchId || 'initial'].join(':') : null

// A later revision or replacement proposal must not inherit chat approval.
export const uiDesignRef = (v) => v?.id ? [v.id, v.revision, v.uiDesignId || 'initial'].join(':') : null

const milestonePhases = [
  ['requirements', '需求'],
  ['prototype', '原型'],
  ['design', 'UI 设计'],
  ['develop', '开发'],
  ['testing', '独立测试'],
  ['acceptance', '验收'],
  ['release', '定版'],
]
const boardPhase = {
  prototyping: 'prototype',
  prototype: 'prototype',
  designing: 'design',
  design: 'design',
  planning: 'develop',
  develop: 'develop',
  testing: 'testing',
  acceptance: 'acceptance',
  accepted: 'release',
}
export function milestoneSteps(v) {
  const active = v.drift
    ? 0
    : v.stage === 'released'
      ? milestonePhases.length
      : milestonePhases.findIndex(([id]) => id === boardPhase[v.stage])
  return milestonePhases.map(([id, label], i) => ({
    id,
    label,
    state: i === active ? 'active' : i > active ? 'pending' : id === 'design' && !v.uiApproved ? 'skipped' : 'passed',
  }))
}

function focusNumber(turns) {
  // Look beyond the model history budget for the most recent confirmed Issue.
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]
    if (t.issue) return t.issue
    if (t.error || t.organize) continue
    const ref = t.text.match(/[#＃]\s*([1-9]\d*)(?![\da-z])|第\s*([1-9]\d*|[一二三四五六七八九十])\s*条需求/i)
    if (ref) return Number(ref[1] || ref[2]) || '一二三四五六七八九十'.indexOf(ref[2]) + 1
  }
}

const step = (action, label, reason, target) => ({ action, label, reason, ...target })
const board = (reason) => step('board', '查看看板', reason)

function planStep(issue, versions) {
  if (!issue) return
  const ref = '#' + issue.n
  if (issue.delivered || issue.state === 'closed')
    return step(
      'issues',
      '需求与缺陷',
      ref + (issue.delivered ? ' 已交付。' : ' 已关闭。') + '请从未完成的需求中选定下一个目标。',
    )
  const assigned = versions.find((m) => m.number === issue.milestone)
  if (assigned)
    return step(
      'start',
      '启动里程碑',
      ref + ' 已排入 ' + assigned.title + '。核对本次范围和目标后，点「生成原型」。',
      { issue: issue.n, milestone: assigned.number },
    )
  const state = ref + (issue.milestone ? ' 的目标版本已不可用。' : ' 尚未排期。')
  if (!versions.length)
    return step('milestone', '新建版本', state + '先填写版本号和交付目标，再把 ' + ref + ' 加入该版本。', {
      issue: issue.n,
    })
  const target = versions.length === 1 ? versions[0] : null
  return step(
    'issue',
    '设置目标版本',
    state +
      (target ? '建议将「目标版本」设为 ' + target.title : '请选择「目标版本」') +
      '，保存后即可启动里程碑。',
    { issue: issue.n, milestone: target?.number },
  )
}

export function projectBrief(p) {
  const { dialog, v } = p
  const versions = p.milestones.filter(
    (m) => m.state === 'open' && isVersion(m.title) && !versionTaken(p, m.title),
  )
  const delivered = new Set(p.history.flatMap((h) => h.r.map((q) => q.n)))
  const ref = focusNumber(dialog.turns)
  const open = p.issues.filter((i) => i.state === 'open' && !delivered.has(i.n))
  const focus = ref
    ? p.issues.find((i) => i.n === ref)
    : open.find((i) => versions.some((m) => m.number === i.milestone)) || open[0]
  const describe = ({ n, title, kind, state, milestone }) => ({
    n,
    title,
    kind,
    state,
    milestone,
    delivered: delivered.has(n),
  })
  const focusIssue = focus && describe(focus)
  const done = v?.tasks.filter((t) => t.status === 'done').length
  let nextStep
  if (p.pending) nextStep = step('sync', '同步 GitHub', '上次创建结果待核实。请先同步 GitHub，避免重复创建。')
  else if (dialog.draft)
    nextStep = step('draft', '查看草稿', '可以直接在会话里修改草稿。定下来后，回复「确认并创建 GitHub Issue」。')
  else if (v && v.stage !== 'released') nextStep = activeStep(v, done)
  else if (ref && !focus)
    nextStep = step('issues', '需求与缺陷', '当前项目未找到 #' + ref + '，请先核对编号和同步状态。')
  else nextStep = planStep(focusIssue, versions)
  return {
    focusIssue,
    issues: open.slice(0, 30).map(describe),
    availableVersions: versions.slice(0, 20).map(({ number, title }) => ({ number, title })),
    progress: v && {
      engine: v.engine,
      scope: v.r.slice(0, 40).map((q) => q.n),
      paused: !!v.paused,
      error: !!v.error,
      changed: v.drift?.slice(0, 40),
      integrated: done,
      total: v.tasks.length,
      testsPassed: v.report?.pass,
      uiDesign: v.uiDesign && { ...v.uiDesign, confirmed: !!v.uiApproved },
      tasks: v.tasks.map(({ i, n, status }) => ({ i, n, status })),
    },
    nextStep,
  }
}

function activeStep(v, done) {
  const blocked = v.tasks.find((t) => t.status === 'blocked')
  const manual = v.tasks.find((t) => t.status === 'manual')
  if (v.drift) {
    if (manual || v.job || v.tasks.some((t) => t.status === 'running'))
      return board('需求范围已变更，先核对并结束在执行的任务，再确认新范围。')
    return step('decide', '调整需求', '需求范围已变更。核对变动并说明调整原因，再生成新修订。')
  }
  if (blocked)
    return step('task', '查看任务', 'W' + blocked.i + ' 受阻。先查看原因，解决后重试这项任务。', {
      task: blocked.i,
    })
  if (v.error && v.stage === 'testing' && v.report?.pass === false)
    return step('report', '查看测试报告', '独立测试未通过。先核对失败证据，再决定局部纠错或复测。')
  if (v.error) return board('当前阶段遇到异常。先核对看板上的错误，处理后点「继续 / 重试」。')
  if (v.paused) return board('里程碑已暂停。核对当前进度，准备好后点「继续 / 重试」。')
  switch (v.stage) {
    case 'prototyping':
      return v.html
        ? step('prototypePreview', '查看原型', '正在更新静态草图，预览暂时保留上一版。')
        : board('正在准备静态草图。生成后请核对界面排布、功能配置和验收条件。')
    case 'prototype':
      return step(
        'prototypePreview',
        '查看原型',
        v.wireframe
          ? '可以边看边聊。有改动就说「更新原型，把……」；定下来就说「按这版原型进入 UI 设计」。'
          : '当前是旧版原型。可以在会话里说「重新生成静态草图」，或确认按现有原型进入 UI 设计。',
      )
    case 'design':
      return step(
        'uiDesign',
        '查看 UI 方案',
        v.uiDesign
          ? '可以边看方案边讨论。定下来后，直接回复「按这版 UI 方案进入开发」。'
          : '静态草图与验收条件已确认。在这里聊定视觉方向后，说「总结前面讨论的 UI 设计，并推进下一步」。',
      )
    case 'designing':
      return board('所选项目模型正在生成 UI 方案。生成后先审阅视觉样张和设计说明。')
    case 'planning':
      return board('AI 正在拆分任务和设计独立测试，完成后可在看板查看分工。')
    case 'develop': {
      if (v.engine === 'manual') {
        const w = v.tasks.find((t) => ready(t, v))
        if (w) return board('W' + w.i + ' 已就绪。请让外部 Agent 通过 Skill 领取并回传结果。')
        if (manual) return board('W' + manual.i + ' 已由外部 Agent 领取，等待回传结果后再集成。')
      }
      return board(
        '已集成 ' + done + '/' + v.tasks.length + ' 项任务。全部集成后将进入独立测试，通过后请验收候选版本。',
      )
    }
    case 'testing':
      return board('已进入独立测试。通过后请对照验收条件检查候选版本。')
    case 'acceptance':
      return step('accept', '验收候选', '独立测试已通过。请核对候选版本和测试证据，符合目标后再验收。')
    case 'accepted':
      return step(
        'release',
        '合入与定版',
        '已验收 ' + v.version + '。请核对提交，确认后合入本地主分支并打标签。',
      )
  }
}
