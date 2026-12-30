import { ArrowUpRight, Eye } from 'lucide-react'
import { SidePanel } from './side-panel.jsx'
import { PrototypePreview } from './prototype.jsx'
import { DesignPreview } from './design.jsx'

const taskStatus = {
  waiting: '待开始', running: '进行中', manual: '已领取', review: '待集成', blocked: '受阻', done: '已集成',
}

const empty = {
  requirements: ['暂无里程碑需求', '需求登记并排入本版本后，会在这里显示。'],
  prototype: ['暂无原型草图', '草图生成完成后，会在这里显示。'],
  design: ['暂无 UI 方案', '生成视觉方案后，可在这里查看样张和设计说明。'],
  develop: ['暂无开发产物', '开发任务拆分完成后，会在这里显示分工、文件范围和交付记录。'],
  testing: ['暂无独立测试产物', '这里会显示测试用例、执行报告和截图。'],
  acceptance: ['暂无可验收的候选版本', '独立测试通过后，会在这里显示候选和验收记录。'],
  release: ['尚未定版', '本地合入并打标签后，会在这里显示版本和交付说明。'],
}

function EmptyArtifact({ kind, skipped }) {
  const [title, description] = skipped
    ? ['没有单独的 UI 设计记录', '这个里程碑沿用旧流程。']
    : empty[kind]
  return <div className="dp-artifact-empty"><h3>{title}</h3><p>{description}</p></div>
}

function Requirements({ p }) {
  return (
    <>
      {p.v.drift?.length > 0 && <p>GitHub 上的需求有变化。这里显示当前里程碑已保存的范围。</p>}
      <h3>需求与验收条件</h3>
      {p.v.r.map((q) => (
        <details key={q.n}>
          <summary>#{q.n} · {q.title}</summary>
          {q.body && <p>{q.body}</p>}
          <strong>验收条件</strong>
          <ul>{q.checks.map((check, i) => <li key={i}>{check}</li>)}</ul>
          <a href={p.url + '/issues/' + q.n} target="_blank" rel="noreferrer">
            在 GitHub 查看 Issue <ArrowUpRight aria-hidden="true" />
          </a>
        </details>
      ))}
    </>
  )
}

function BuildLink({ runPreview }) {
  return <button type="button" className="dp-btn" onClick={runPreview}><Eye aria-hidden="true" />运行候选预览</button>
}

function Development({ v, runPreview }) {
  const dir = v.slug && 'openspec/changes/' + (v.archivedAs ? 'archive/' + v.archivedAs : v.slug)
  return (
    <>
      <div>
        <h3>开发计划与交付</h3>
        <p>{v.tasks.filter((w) => w.status === 'done').length} / {v.tasks.length} 项已集成</p>
        {dir && <p>OpenSpec：<code>{dir}/tasks.md</code></p>}
      </div>
      {v.tasks.map((w) => (
        <details key={w.i}>
          <summary>W{w.i} · {w.title}</summary>
          <small>#{w.n} · {taskStatus[w.status]}</small>
          <p>{w.brief}</p>
          <p>文件范围：{w.files?.join('、') || '暂无'}</p>
          {w.after?.length > 0 && <p>依赖：{w.after.map((i) => 'W' + i).join('、')}</p>}
          {w.summary && <p>交付记录：{w.summary}</p>}
          {w.integrated && <p>集成提交：<code>{w.integrated}</code></p>}
          {w.error && <p>{w.error}</p>}
        </details>
      ))}
      {hasBundle(v) && <BuildLink runPreview={runPreview} />}
    </>
  )
}

const hasBundle = (v) => !!v.sha && ['testing', 'acceptance', 'accepted', 'released'].includes(v.stage)
const localDate = (at) => new Date(at).toLocaleString('zh-CN')

function Acceptance({ p, runPreview }) {
  const { v } = p
  const approved = !!v.accepted && v.accepted === v.sha
  const when = approved && p.events?.find((e) => e.message === '本人已验收' && e.details === v.sha)?.at
  return (
    <>
      <div>
        <h3>{v.report?.candidate || v.version}</h3>
        <p>{approved ? '本人已验收' : '独立测试已通过，待本人验收'}{when ? ' · ' + localDate(when) : ''}</p>
        <p>候选提交：<code>{v.sha}</code></p>
      </div>
      {hasBundle(v) && <BuildLink runPreview={runPreview} />}
    </>
  )
}

function Release({ v }) {
  return (
    <>
      <div>
        <h3>{v.version} · 本地定版</h3>
        {v.date && <p>{localDate(v.date)}</p>}
        <p>标签：<code>{v.version}</code></p>
        <p>交付提交：<code>{v.sha}</code></p>
        {v.archivedAs && <p>OpenSpec 归档：<code>openspec/changes/archive/{v.archivedAs}</code></p>}
      </div>
      {v.notes && <div><h3>交付说明</h3><p>{v.notes}</p></div>}
    </>
  )
}

export const stageArtifactId = 'dp-stage-artifact'

export function DraftPreview({ draft, close, edit }) {
  return (
    <SidePanel title="需求草稿" close={close}>
      <div className="dp-contents dp-artifacts">
        <small>本地草稿 · 尚未提交</small>
        <h2>{draft.title}</h2>
        <p className="dp-draft-body">{draft.body}</p>
        <h3>验收条件</h3>
        <ul>{draft.checks.map((item, i) => <li key={i}>{item}</li>)}</ul>
        <p>可以发消息修改内容。确认后，回复「确认并创建 GitHub Issue」。</p>
        {edit && <button type="button" className="dp-btn" onClick={edit}>手动编辑</button>}
      </div>
    </SidePanel>
  )
}

export function StageArtifacts({ p, step, close, report, runPreview }) {
  const { v } = p
  const { id, label, state } = step
  if (id === 'prototype' && v.html) return <PrototypePreview p={p} close={close} id={stageArtifactId} />
  let content
  if (id === 'requirements' && v.r.length) content = <Requirements p={p} />
  else if (id === 'design' && v.uiDesign) content = <DesignPreview v={v} />
  else if (id === 'develop' && v.tasks.length) content = <Development v={v} runPreview={runPreview} />
  else if (id === 'testing' && v.cases?.length) content = report
  else if (id === 'acceptance' && v.sha && (v.accepted === v.sha || (v.report?.sha === v.sha && v.report.pass)))
    content = <Acceptance p={p} runPreview={runPreview} />
  else if (id === 'release' && v.stage === 'released') content = <Release v={v} />
  return (
    <SidePanel title={label + '产物'} close={close} id={stageArtifactId}>
      <div className="dp-contents dp-artifacts">
        <small>{v.version} · R{v.revision}</small>
        {content || <EmptyArtifact kind={id} skipped={state === 'skipped'} />}
      </div>
    </SidePanel>
  )
}
