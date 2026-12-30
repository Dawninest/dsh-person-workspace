import { useEffect, useState } from 'react'
import { CheckCircle2, Clock, LoaderCircle, Pause, TriangleAlert } from 'lucide-react'

const icons = {
  running: LoaderCircle,
  waiting: Clock,
  done: CheckCircle2,
  paused: Pause,
  error: TriangleAlert,
}
const names = {
  prototyping: '草图生成',
  designing: 'UI 方案生成',
  planning: '任务拆分与测试设计',
  testing: '独立测试',
  develop: '开发',
}

export function activity(v) {
  const { stage, job, tasks } = v
  const name = names[stage] || '当前阶段'
  if (v.drift)
    return [
      'error',
      '需求范围有变化',
      v.drift.map((n) => '#' + n).join('、') + ' 已变更，请核对范围并重新确认。',
    ]
  if (v.paused) return ['paused', '里程碑已暂停', '核对当前进度后，可点「继续 / 重试」恢复。']
  if (v.error) return ['error', name + '失败', v.error]
  if (stage === 'prototype')
    return v.wireframe
      ? ['done', '静态草图已生成', '请核对界面排布、功能配置和验收条件。']
      : ['done', '旧版交互原型', '可打开原型面板，按新的范围生成静态草图。']
  if (stage === 'design')
    return v.uiDesign
      ? ['waiting', 'UI 方案待确认', '审阅配色、组件样张和美术方向，确认后才安排开发。']
      : ['waiting', '等待 UI 设计方向', '原型和验收条件已确认。打开「UI 设计」填写方向，或先回到对话讨论。']
  if (stage === 'develop') {
    const running = tasks.filter((w) => w.status === 'running')
    if (running.length) {
      const title =
        running.length === 1 ? '正在开发 · ' + running[0].title : '正在并行开发 ' + running.length + ' 项任务'
      return [
        'running',
        title,
        running.map((w) => 'W' + w.i + ' · #' + w.n).join('　'),
        running.map((w) => w.started).sort()[0],
      ]
    }
    if (tasks.some((w) => w.status === 'blocked'))
      return ['error', '开发任务受阻', '请在「等你」中查看原因并处理。']
    if (tasks.some((w) => w.status === 'review'))
      return ['waiting', '等待集成', '开发会话已完成，等待工作台合入改动。']
    if (tasks.every((w) => w.status === 'done'))
      return ['waiting', '等待独立测试', '开发任务已集成，正在准备测试候选。']
    if (v.engine === 'manual') return ['waiting', '等待外部 Agent', '通过 Skill 领取开发任务并回传结果。']
    return ['waiting', '等待派工', '工作台将按任务依赖和可用会话自动安排开发。']
  }
  if (!names[stage]) return null
  if (!job) return ['waiting', '等待启动' + name, '工作台尚未开始执行。']
  const status = job.activity
  if (stage === 'prototyping' || stage === 'designing') {
    const forUI = stage === 'designing'
    const detail = {
      waiting: '等待模型响应',
      processing: '模型正在处理需求',
      receiving: '已收到 ' + status?.chars?.toLocaleString('zh-CN') + ' 个字符',
    }[status?.step]
    return [
      'running',
      forUI ? '正在生成 UI 方案' : '正在生成静态草图',
      [status?.model, detail, forUI ? '生成后请确认视觉样张与设计说明。' : '共 ' + v.r.length + ' 条需求，生成后请确认布局、功能和验收条件。']
        .filter(Boolean)
        .join(' · '),
      job.started,
    ]
  }
  if (stage === 'planning')
    return [
      'running',
      status?.step === 'validating' ? '正在校验开发计划' : '正在拆分任务并设计测试',
      '完成后，开发任务将显示在下方看板。',
      job.started,
    ]
  return [
    'running',
    status?.step === 'checking' ? '正在审查代码并执行独立测试' : '正在准备测试环境',
    '共 ' + v.cases.length + ' 条用例，通过后请验收候选版本。',
    job.started,
  ]
}

function Elapsed({ start, end }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (end) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [end])
  const seconds = Math.max(0, Math.floor(((end || now) - start) / 1000))
  const pad = (n) => String(n).padStart(2, '0')
  return (
    <span className="dp-elapsed" role="timer" aria-live="off">
      {end ? '用时' : '已用'} {pad(Math.floor(seconds / 60))}:{pad(seconds % 60)}
    </span>
  )
}

export function Activity({ p }) {
  const a = activity(p.v)
  if (!a) return null
  const [state, title, detail, started] = a
  const Icon = icons[state]
  const failure =
    p.v.error && !p.v.paused && p.events.find((e) => e.message === '需要处理' && e.details === p.v.error)
  const last = failure && p.events.find((e) => e.seq < failure.seq && e.message.startsWith('阶段执行 · '))
  const start = Date.parse(started || (last?.message === '阶段执行 · ' + p.v.stage ? last.at : ''))
  return (
    <div className={'dp-activity ' + state}>
      <Icon aria-hidden="true" className={state === 'running' ? 'spin' : ''} />
      <div role="status">
        <strong>{title}</strong>
        <div>{detail}</div>
      </div>
      {Number.isFinite(start) && <Elapsed start={start} end={failure && Date.parse(failure.at)} />}
    </div>
  )
}
