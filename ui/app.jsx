import { useState as S, useEffect as E, useRef } from 'react'
import {
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconFlatListOutlineRegular,
  IconRefreshOutlineRegular,
  Menu,
  MenuItemButton,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Chat } from './chat.jsx'
import { Activity, activity } from './activity.jsx'
import { DesignPreview } from './design.jsx'
import { PrototypePreview } from './prototype.jsx'
import { DraftPreview, StageArtifacts, stageArtifactId } from './artifacts.jsx'
import { api } from './api.js'
import { Mark } from './mark.jsx'
import { milestoneSteps } from '../core/workflow.js'
import { displayName } from '../core/identity.js'
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  CheckCircle2,
  GitBranch,
  GitCommitHorizontal,
  KeyRound,
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  Plus,
  Play,
  Pause,
  Clock,
  BookOpen,
  LayoutDashboard,
  PanelsTopLeft,
  CircleDot,
  TriangleAlert,
  Bug,
  Inbox,
  LoaderCircle,
  X,
  Eye,
  LockKeyhole,
  Search,
  FolderGit2,
  FolderOpen,
  Layers3,
  NotebookPen,
  Compass,
  Palette,
} from 'lucide-react'
const phase = {
  prototyping: '设计原型',
  prototype: '确认原型',
  designing: '生成 UI 方案',
  design: 'UI 设计',
  planning: '拆分与测试设计',
  develop: '并行开发',
  testing: '独立验证',
  acceptance: '待你验收',
  accepted: '已验收',
  released: '已定版',
}
const states = {
  waiting: '待开始',
  manual: '已领取',
  running: '执行中',
  review: '待集成',
  blocked: '受阻',
  done: '已集成',
}
const tabs = [
  ['board', '工作看板', LayoutDashboard],
  ['issues', '需求与缺陷', CircleDot],
  ['versions', '版本', Layers3],
  ['tests', '独立验收', ShieldCheck],
  ['log', '提交记录', GitCommitHorizontal],
  ['notes', '项目知识', BookOpen],
]
const dt = (t) =>
  t
    ? new Date(t).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
const short = (s) => s?.slice(0, 8)
const ratio = (v) => v?.tasks.filter((w) => w.status === 'done').length || 0
const isOpen = (i) => i.state === 'open'
const modelName = (model) => model?.name || model?.id || '请先在对话中选择模型'
function Msg({ type = 'error', children }) {
  return children ? (
    <div className={'dp-msg ' + type} role="status">
      {type === 'error' ? <TriangleAlert /> : <CheckCircle2 />}
      <span>{children}</span>
    </div>
  ) : null
}
function Btn({ children, primary, icon: Icon, busy, ...props }) {
  return (
    <button className={'dp-btn' + (primary ? ' primary' : '')} type="button" {...props}>
      {busy ? <LoaderCircle className="spin" /> : Icon ? <Icon /> : null}
      {children}
    </button>
  )
}
function Empty({ icon: Icon = Inbox, title, children }) {
  return (
    <div className="dp-empty">
      <Icon size={36} strokeWidth={1.4} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
function Entry({ onConnect, back }) {
  const [url, set] = S(''),
    [local, setLocal] = S(''),
    [picking, setPicking] = S(false),
    [status, update] = S(''),
    [live, setLive] = S(null),
    [err, msg] = S('')
  const picker = window.__DSH_DIRECTORY_PICKER__
  const busy = !!status || picking
  function changeDirectory(path) {
    setLocal(path)
    msg('')
  }
  async function chooseDirectory() {
    if (busy) return
    setPicking(true)
    try {
      const path = await picker.pick()
      if (path) changeDirectory(path)
    } catch {
      msg('无法打开文件夹选择器，请手动输入本地仓库路径。')
    } finally {
      setPicking(false)
    }
  }
  const valid =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[a-z\d-]+\/[a-z\d_.-]+\/?$/i.test(
      url.trim(),
    )
  async function submit(e) {
    e.preventDefault()
    if (!url.trim() || busy) return
    if (!valid) return msg('请填写 GitHub 仓库地址，例如 https://github.com/owner/repo')
    update(live ? '正在同步仓库…' : '正在检查权限…')
    msg('')
    try {
      if (!live) setLive(await api({ op: 'check', url }))
      else
        await onConnect(
          await api({ op: 'connect', url, local: local.trim(), repoId: live.id, login: live.login }),
        )
    } catch (e) {
      msg(e.message)
      if (e.code !== 'LOCAL_REPO') setLive(null)
    } finally {
      update('')
    }
  }
  return (
    <main className="dp-entry">
      <div className="dp-topbar" data-window-drag>
        {back ? (
          <Btn icon={ArrowLeft} onClick={back}>
            返回
          </Btn>
        ) : (
          <span className="dp-brand">
            <PanelsTopLeft />
            {displayName}
          </span>
        )}
        <span className="space" />
        <span className="dp-quiet">
          <LockKeyhole />
          本机工作台
        </span>
      </div>
      <div className="dp-center">
        <form className="dp-connect" onSubmit={submit}>
          <Mark />
          <h1>连接 GitHub 仓库</h1>
          <p>把需求、代码和验收放在同一个项目里。</p>
          <label>仓库地址</label>
          <div className="dp-address">
            <FolderGit2 />
            <input
              type="text"
              aria-label="仓库地址"
              value={url}
              disabled={busy}
              onChange={(e) => {
                set(e.target.value)
                setLive(null)
                msg('')
              }}
              placeholder="https://github.com/owner/repo"
              spellCheck="false"
              autoComplete="off"
            />
            {live && <CheckCircle2 className="green" />}
          </div>
          <div className="dp-perms">
            {[
              [KeyRound, live ? '已登录 · ' + live.login : 'GitHub 身份'],
              [GitBranch, '代码读写'],
              [ShieldCheck, 'Issues 与里程碑管理'],
            ].map(([Icon, name]) => (
              <div key={name}>
                <Icon />
                {name}
                <span className="space" />
                {live ? (
                  <CheckCircle2 className="green" />
                ) : status ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <span className="dp-tiny">待检查</span>
                )}
              </div>
            ))}
          </div>
          {live && (
            <div className="dp-local">
              <label htmlFor="dp-local-path">本地仓库目录（选填）</label>
              <div className="row">
                <input
                  id="dp-local-path"
                  value={local}
                  title={local || undefined}
                  disabled={busy}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => changeDirectory(e.target.value)}
                  placeholder="留空自动克隆到独立目录"
                  aria-describedby="dp-local-hint"
                />
                {typeof picker?.pick === 'function' && (
                  <Btn icon={FolderOpen} busy={picking} disabled={busy} onClick={chooseDirectory}>
                    选择文件夹
                  </Btn>
                )}
              </div>
              <small id="dp-local-hint">选空文件夹会直接克隆到这里；已有同源仓库可直接使用。</small>
            </div>
          )}
          <Msg>{err}</Msg>
          <Btn primary busy={!!status} type="submit" disabled={!url.trim() || busy}>
            {status || (live ? '进入项目' : '检查连接')}
            {!status && <ArrowRight />}
          </Btn>
          <details>
            <summary>如何连接仓库？</summary>
            <p>
              使用本机 GitHub CLI 的登录身份。请在终端通过 <code>gh auth login</code>{' '}
              登录，选择有仓库写入权限的账号并启用 Issues。支持空仓库与 SSH 地址。检查权限不会创建提交。
            </p>
          </details>
        </form>
      </div>
    </main>
  )
}
function Meter({ done, total }) {
  return (
    <div className="dp-meter">
      <i style={{ width: (total ? (done / total) * 100 : 0) + '%' }} />
    </div>
  )
}
function Group({ title, children, icon: Icon = CircleDot, kind }) {
  const items = children.filter(Boolean)
  return (
    <section className={'dp-col ' + kind}>
      <header>
        <Icon />
        {title}
        <small>{items.length}</small>
      </header>
      {items.length ? items : <div className="dp-blank">暂无</div>}
    </section>
  )
}
function Tile({ top, title, line, tag, onClick }) {
  return (
    <button type="button" className="dp-tile" onClick={onClick}>
      <small>{top}</small>
      <b>{title}</b>
      <span>{line}</span>
      {tag && <em>{tag}</em>}
    </button>
  )
}

function ProjectChoice({ name, count, current, icon: Icon, onSelect }) {
  return (
    <MenuItemButton icon={<Icon aria-hidden="true" />} current={current} onSelect={onSelect}>
      <span className="dp-menu-line">
        <span className="dp-truncate" title={name}>
          {name}
        </span>
        {count > 0 && (
          <span className="dp-badge" aria-label={count + ' 条待办'}>
            {count}
          </span>
        )}
        {current && <IconCheckOutlineRegular size={14} aria-hidden="true" />}
      </span>
    </MenuItemButton>
  )
}

function ProjectInfo({ p, count }) {
  const v = p.v
  const status = v && activity(v)
  const done = ratio(v)
  const issues = p.issues.filter(isOpen)
  const bugs = issues.filter((i) => i.kind === 'bug').length
  return (
    <div className="dp-info">
      <a href={p.url} target="_blank" rel="noreferrer" role="menuitem" title={p.name}>
        <span className="dp-truncate">{p.name}</span>
        <ArrowUpRight size={14} />
      </a>
      {p.branch && (
        <div className="dp-branch">
          <GitBranch size={13} />
          <span className="dp-truncate" title={p.branch}>
            {p.branch}
          </span>
        </div>
      )}
      {p.blocked ? (
        <div>请恢复 GitHub 连接</div>
      ) : (
        <>
          {v ? (
            <div className="dp-milestone">
              <div className="dp-menu-line">
                <strong className="dp-truncate" title={v.version}>
                  {v.version}
                </strong>
                <span className="dp-info-state">
                  {status?.[0] === 'running' && <LoaderCircle aria-hidden="true" className="spin" />}
                  {v.stage === 'develop' && status?.[0] === 'running'
                    ? '正在开发'
                    : status?.[1] || phase[v.stage]}
                </span>
              </div>
              <div className="dp-goal" title={v.goal}>
                {v.goal}
              </div>
              {v.tasks.length > 0 && (
                <div className="dp-menu-line">
                  <Meter done={done} total={v.tasks.length} />
                  <span>
                    {done} / {v.tasks.length} 项已集成
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="dp-milestone">尚未启动里程碑</div>
          )}
          <div className="dp-counts">
            <span>{issues.length - bugs} 个开放需求</span>
            <span>{bugs} 个开放缺陷</span>
            <span>{count} 条待办</span>
          </div>
        </>
      )}
    </div>
  )
}

function ProjectHeader({ all, pid, p, count, tab, choose, view, busy, sync, modal, preview }) {
  const [popup, setPopup] = S('')
  const current = all.find((item) => item.id === pid)
  const title = pid === 'all' ? '全部待办' : p?.name || current?.name
  function switchTo(key) {
    setPopup('')
    if (key !== pid || tab) choose(key)
  }
  return (
    <div className="dp-topbar" data-window-drag={!modal || undefined}>
      <Menu
        portal
        open={popup === 'projects'}
        onClose={() => setPopup('')}
        className="dp-chooser"
        listClassName="dp-project-menu"
        anchor={
          <button
            type="button"
            className="dp-title"
            aria-haspopup="menu"
            aria-expanded={popup === 'projects'}
            onClick={() => setPopup(popup === 'projects' ? '' : 'projects')}
          >
            <span className="dp-truncate" title={title}>
              {title}
            </span>
            <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
          </button>
        }
      >
        <ProjectChoice
          name="全部待办"
          icon={Inbox}
          count={count}
          current={pid === 'all'}
          onSelect={() => switchTo('all')}
        />
        <div className="dp-menu-heading dp-existing">
          已有项目
          <button
            type="button"
            role="menuitem"
            aria-label="连接仓库"
            title="连接仓库"
            onClick={() => switchTo('new')}
          >
            <Plus size={16} />
          </button>
        </div>
        {all.map((o) => (
          <ProjectChoice
            key={o.id}
            name={o.name}
            icon={FolderGit2}
            count={o.items?.length}
            current={o.id === pid}
            onSelect={() => switchTo(o.id)}
          />
        ))}
      </Menu>
      <span className="space" />
      {p && (
        <Menu
          portal
          align="end"
          open={popup === 'details'}
          onClose={() => setPopup('')}
          listClassName="dp-project-menu"
          anchor={
            <Tooltip label="当前项目" side="bottom" align="end" portal disabled={popup === 'details'}>
              <button
                type="button"
                className="dp-current"
                aria-label="当前项目"
                aria-haspopup="menu"
                aria-expanded={popup === 'details'}
                onClick={() => setPopup(popup === 'details' ? '' : 'details')}
              >
                <IconFlatListOutlineRegular size={16} aria-hidden="true" />
              </button>
            </Tooltip>
          }
        >
          <div className="dp-menu-heading dp-sync">
            <span aria-live="polite">
              GitHub · {busy ? '处理中…' : p.synced ? '同步于 ' + dt(p.synced) : '尚未同步'}
            </span>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              aria-label="同步 GitHub"
              title="同步 GitHub"
              onClick={sync}
            >
              <IconRefreshOutlineRegular size={15} className={busy ? 'spin' : undefined} />
            </button>
          </div>
          <ProjectInfo p={p} count={current?.items?.length || 0} />
          {!p.blocked && p.v?.html && (
            <MenuItemButton icon={<Eye aria-hidden="true" />} onSelect={() => { setPopup(''); preview() }}>
              查看原型
            </MenuItemButton>
          )}
          {!p.blocked &&
            tabs.map(([id, label, Icon]) => (
              <MenuItemButton
                key={id}
                current={id === tab}
                icon={<Icon aria-hidden="true" />}
                onSelect={() => {
                  setPopup('')
                  view(id)
                }}
              >
                <span className="dp-menu-line">
                  {label}
                  {id === tab && <IconCheckOutlineRegular size={14} aria-hidden="true" />}
                </span>
              </MenuItemButton>
            ))}
        </Menu>
      )}
    </div>
  )
}

function All({ items, choose }) {
  return (
    <div className="dp-inbox">
      <div className="dp-heading">
        <div>
          <small>全部项目</small>
          <h1>
            待确认 <span>{items.length}</span>
          </h1>
        </div>
      </div>
      {items.length ? (
        <div className="dp-list">
          {items.map(({ p, item }) => {
            const Icon =
              {
                draft: NotebookPen,
                task: TriangleAlert,
                prototypePreview: Eye,
                uiDesign: Palette,
                accept: ShieldCheck,
                release: GitBranch,
                connection: KeyRound,
                pending: RefreshCw,
                pause: Pause,
                error: TriangleAlert,
                decide: CircleDot,
              }[item.kind] || Inbox
            return (
              <button key={[p.id, item.kind, item.task].join(':')} onClick={() => choose(p.id, item)}>
                <Icon className="blue" />
                <div>
                  <b>{item.title}</b>
                  <small>
                    {p.name}
                    {p.version && item.kind !== 'draft' ? ' · ' + p.version : ''}
                  </small>
                </div>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      ) : (
        <Empty icon={CheckCircle2} title="暂无待确认事项">
          <p>点击左上角「全部待办」选择项目，和 AI 聊聊需求。</p>
        </Empty>
      )}
    </div>
  )
}
function Board({ p, show, act, busy, artifact, showArtifact }) {
  const v = p.v
  if (!v)
    return (
      <Empty icon={Compass} title="规划第一个里程碑">
        <p>将需求或 Bug 加入目标版本，再让 AI 准备原型。</p>
        <div className="row">
          <Btn icon={Plus} onClick={() => show('issue')}>
            登记 Issue
          </Btn>
          <Btn primary onClick={() => show(p.milestones.length ? 'start' : 'milestone')}>
            {p.milestones.length ? '启动里程碑' : '新建版本'}
          </Btn>
        </div>
      </Empty>
    )
  const done = ratio(v),
    count = v.tasks.length,
    report = v.report
  const focus = {
    prototype: ['查看原型', 'prototypePreview'],
    prototyping: v.html && ['查看原型', 'prototypePreview'],
    design: [v.uiDesign ? '手动调整 UI 方案' : '手动填写 UI 方向', 'uiDesign'],
    designing: v.error && !v.job ? ['调整 UI 设计', 'uiDesign'] : null,
    acceptance: ['验收候选', 'accept'],
    accepted: ['合入与定版', 'release'],
    released: ['下一里程碑', 'start'],
  }[v.stage]
  return (
    <>
      <div className="dp-heading">
        <div>
          <small>
            {v.version} · {v.paused ? '已暂停' : phase[v.stage]}
            {!v.standalone && v.stage !== 'released' && (
              <span title={p.model?.provider}> · 项目模型：{modelName(p.model)}</span>
            )}
          </small>
          <h1>{v.goal}</h1>
        </div>
        {focus && (focus[1] === 'prototypePreview' || (!v.drift && (!v.error || v.stage === 'designing') && !v.paused)) && (
          <Btn primary onClick={() => focus[1] === 'prototypePreview' ? showArtifact('prototype') : show(focus[1])}>
            {focus[0]} <ChevronRight />
          </Btn>
        )}
      </div>
      <Activity p={p} />
      {count > 0 && (
        <div className="dp-track">
          <strong>
            {done} / {count} 项已集成
          </strong>
          <Meter done={done} total={count} />
          <span>{Math.round((done / count) * 100)}%</span>
        </div>
      )}
      <div className="dp-stages" role="list" aria-label="里程碑步骤">
        {milestoneSteps(v).map(({ id, label, state }, i) => (
          <span
            className={state}
            key={id}
            role="listitem"
            aria-current={state === 'active' ? 'step' : undefined}
            aria-label={label + ({ passed: '，已完成', skipped: '，旧流程未单独评审', pending: '，待开始' }[state] || '')}
          >
            <button
              type="button"
              className="dp-stage-trigger"
              aria-label={'查看' + label + '产物'}
              title={'查看' + label + '产物'}
              aria-expanded={artifact === id}
              aria-controls={artifact === id ? stageArtifactId : undefined}
              onClick={() => showArtifact(id)}
            >
              {state === 'passed' ? <CheckCircle2 aria-hidden="true" /> : <span className="dp-stage-number" aria-hidden="true">{i + 1}</span>}
              {label}
              {state === 'skipped' && <small>旧流程</small>}
            </button>
          </span>
        ))}
      </div>
      <div className="row wrap dp-actions">
        <Btn icon={ShieldCheck} onClick={() => showArtifact('testing')}>
          独立测试 ·{' '}
          {report
            ? report.results.filter((x) => x.pass).length + '/' + report.results.length
            : v.cases
              ? v.cases.length + ' 条用例'
              : '待设计'}
        </Btn>
        {v.uiApproved && v.uiDesign && (
          <Btn icon={Palette} onClick={() => showArtifact('design')}>
            查看 UI 设计
          </Btn>
        )}
        {v.stage !== 'released' && (
          <>
            <Btn icon={NotebookPen} onClick={() => show('decide')}>
              调整需求
            </Btn>
            {!v.drift && (
              <Btn
                disabled={busy || (!v.standalone && (v.paused || v.error) && !p.model)}
                icon={v.paused || v.error ? Play : Pause}
                onClick={() => act(v.paused || v.error ? 'continue' : 'pause')}
              >
                {v.paused || v.error ? '继续 / 重试' : '暂停'}
              </Btn>
            )}
          </>
        )}
        {['testing', 'acceptance', 'accepted', 'released'].includes(v.stage) && (
          <Btn icon={Eye} onClick={() => show('preview')}>
            运行预览
          </Btn>
        )}
      </div>
      {count ? (
        <div className="dp-cols">
          {[
            [Clock, '待开始', ['waiting'], 'mute'],
            [Play, '进行中', ['running', 'review', 'manual'], 'blue'],
            [TriangleAlert, '等你', ['blocked'], 'orange'],
            [CheckCircle2, '已完成', ['done'], 'green'],
          ].map(([Icon, title, match, k]) => (
            <Group key={title} title={title} icon={Icon} kind={k}>
              {v.tasks
                .filter((w) => match.includes(w.status))
                .map((w) => (
                  <Tile
                    key={w.i}
                    top={'#' + w.n + '   ·   W' + w.i}
                    title={w.title}
                    line={
                      w.error ||
                      (w.after.some((i) => v.tasks[i - 1].status !== 'done') &&
                        '等待依赖 ' + w.after.map((i) => 'W' + i).join('、')) ||
                      states[w.status]
                    }
                    tag={w.engine}
                    onClick={() => show('task', w)}
                  />
                ))}
            </Group>
          ))}
        </div>
      ) : (
        <div className="dp-list">
          {v.r.map((q) => (
            <button
              key={q.n}
              onClick={() =>
                show(
                  'issue',
                  p.issues.find((i) => i.n === q.n),
                )
              }
            >
              <CircleDot />
              <b>{q.title}</b>
              <small>#{q.n}</small>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
function Browse({ p, tab, show }) {
  const [query, set] = S(''),
    [filter, choose] = S('all')
  const match = (text) => text.toLowerCase().includes(query.toLowerCase())
  const v = p.v
  if (tab === 'tests') return <Report p={p} show={show} />
  if (tab === 'notes')
    return (
      <>
        <h2>需求快照 {v ? '· R' + v.revision : ''}</h2>
        {v?.r.map((q) => (
          <details key={q.n}>
            <summary>
              #{q.n} {q.title}
            </summary>
            <p>{q.body}</p>
            {q.checks.map((c) => (
              <p key={c}>✓ {c}</p>
            ))}
          </details>
        ))}
        <h2>决策记录</h2>
        {v?.decisions?.map((d) => (
          <p key={d.at}>
            {dt(d.at)}　{d.text}
          </p>
        ))}
        <h2>活动记录</h2>
        {p.events.map((e) => (
          <div className="dp-event" key={e.seq}>
            <small>{dt(e.at)}</small>
            <div>
              {e.message}
              <small>{e.details}</small>
            </div>
          </div>
        ))}
      </>
    )
  let rows = []
  if (tab === 'issues')
    rows = p.issues
      .filter(
        (i) =>
          match('#' + i.n + i.title + i.body) &&
          (filter === 'all' || i.kind === filter || i.state === filter),
      )
      .map((i) => {
        const Icon = i.kind === 'bug' ? Bug : CircleDot
        return (
          <button key={i.id} onClick={() => show('issue', i)}>
            <Icon className={!isOpen(i) ? 'muted' : i.kind === 'bug' ? 'orange' : 'green'} />
            <div>
              <b>{i.title}</b>
              <small>
                #{i.n}　{p.milestones.find((m) => m.number === i.milestone)?.title || '未排期'}
                {i.ref ? ' · 关联 #' + i.ref : ''}
              </small>
            </div>
            <small>{isOpen(i) ? '开放' : '已关闭'}</small>
            <ChevronRight />
          </button>
        )
      })
  if (tab === 'log')
    rows = p.logs
      .filter((c) => match(c.sha + c.title + c.files.join(' ')))
      .map((c) => (
        <button key={c.sha} onClick={() => show('commit', c)}>
          <GitCommitHorizontal />
          <div>
            <b>{c.title}</b>
            <small>
              {short(c.sha)}　{dt(c.at)} · {c.files.length} 个文件
            </small>
          </div>
          <small>{c.issue ? '#' + c.issue : '待关联'}</small>
          <ChevronRight />
        </button>
      ))
  if (tab === 'versions')
    rows = p.milestones
      .filter((m) => match(m.title))
      .map((m) => {
        const items = p.issues.filter((i) => i.milestone === m.number),
          done = items.filter((i) => !isOpen(i)).length
        return (
          <button key={m.number} onClick={() => show('version', m)}>
            <Layers3 />
            <div>
              <b>{m.title}</b>
              <small>
                关闭 {done} / {items.length} ·{' '}
                {p.history.find((h) => h.version === m.title)
                  ? '本地已定版'
                  : m.state === 'open'
                    ? '计划版本'
                    : '里程碑已关闭'}
              </small>
            </div>
            <small>
              {p.releases.find((r) => r.name === m.title && !r.draft)
                ? '已发布'
                : p.tags.some((t) => t.name === m.title)
                  ? '远程已标记'
                  : '未发布'}
            </small>
            <ChevronRight />
          </button>
        )
      })
  return (
    <>
      <div className="row dp-find">
        <Search />
        <input
          value={query}
          placeholder={tab === 'issues' ? '搜索标题或 #编号' : '搜索记录'}
          onChange={(e) => set(e.target.value)}
        />
        {tab === 'issues' && (
          <select value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="all">全部</option>
            <option value="open">开放</option>
            <option value="closed">已关闭</option>
            <option value="feature">需求</option>
            <option value="bug">Bug</option>
          </select>
        )}
      </div>
      <div className="dp-list">{rows.length ? rows : <Empty title="没有匹配的记录" />}</div>
    </>
  )
}
function stepText([op, label, value]) {
  const actions = {
    fill: '在「' + label + '」中输入 ' + value,
    click: '点击「' + label + '」',
    select: '在「' + label + '」中选择「' + value + '」',
    reload: '刷新页面',
    see: '确认页面显示「' + label + '」',
    absent: '确认页面未显示「' + label + '」',
  }
  return actions[op]
}
function Report({ p, show }) {
  const v = p.v
  if (!v?.cases)
    return (
      <Empty icon={ShieldCheck} title="暂无独立验收记录">
        <p>确认需求后，将在不读取开发资料的情况下设计用例。</p>
      </Empty>
    )
  const r = v.report
  return (
    <>
      <h2>
        {r?.candidate || '测试设计'} · {r ? (r.pass ? '全部通过' : '未通过') : '用例已冻结'}
      </h2>
      <p>
        R{v.revision} · {v.r.length} 条需求 · {v.cases.length} 条必测{r ? ' · ' + short(r.sha) : ''}
      </p>
      {r && <Msg type={r.review.pass ? 'good' : 'error'}>代码审查：{r.review.summary}</Msg>}
      {v.cases.map((c, i) => (
        <details key={i}>
          <summary>
            #{c.n}　{c.title}　{!r ? '待运行' : r.results[i]?.pass ? '通过' : '未通过'}
          </summary>
          <p>{v.r.find((q) => q.n === c.n)?.checks[c.criterion - 1]}</p>
          {c.steps.map((s, j) => (
            <p key={j}>
              {j + 1}. {stepText(s)}
            </p>
          ))}
          {r && (
            <>
              <Msg>{r.results[i]?.error}</Msg>
              <Proof pid={p.id} file={r.results[i]?.proof} />
            </>
          )}
        </details>
      ))}
      <details>
        <summary>测试设计输入与工具范围</summary>
        <pre>{JSON.stringify(v.qaInputs, null, 2)}</pre>
      </details>
      {v.reports.length > 1 && (
        <details>
          <summary>历史执行 · {v.reports.length}</summary>
          {v.reports.map((r) => (
            <details key={r.at}>
              <summary>
                {r.candidate}　{short(r.sha)}　{r.pass ? '通过' : '未通过'} · {dt(r.at)}
              </summary>
              <p>{r.review.summary}</p>
              {r.results.map((result, n) => (
                <div key={n}>
                  <p>
                    #{result.n} · {result.title} · {result.pass ? '通过' : '失败'}
                  </p>
                  <Msg>{result.error}</Msg>
                  <Proof pid={p.id} file={result.proof} />
                </div>
              ))}
            </details>
          ))}
        </details>
      )}
    </>
  )
}
function Proof({ pid, file }) {
  const [url, set] = S('')
  const [err, failure] = S('')
  if (!file) return null
  if (err) return <Msg>{err}</Msg>
  return url ? (
    <img src={url} alt="测试时的页面截图" />
  ) : (
    <Btn
      icon={Eye}
      onClick={() =>
        api({ op: 'proof', name: file, pid })
          .then(set)
          .catch(() => failure('无法读取截图，请检查本机测试记录。'))
      }
    >
      查看截图
    </Btn>
  )
}
function Frame({ html }) {
  const prefix = `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline' blob:;style-src 'unsafe-inline' blob:; img-src data: blob:;connect-src 'none';form-action 'none';object-src 'none';base-uri 'none';frame-src 'none'">`
  const memory = `<script>for(const name of ['localStorage','sessionStorage']){const values=new Map();Object.defineProperty(window,name,{value:{get length(){return values.size},getItem(k){return values.get(String(k))??null},setItem(k,v){values.set(String(k),String(v))},removeItem(k){values.delete(String(k))},clear(){values.clear()},key(i){return [...values.keys()][i]??null}}})}</script>`
  return (
    <>
      <iframe
        title="交互原型"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={prefix + memory + html}
      />
      <small>预览数据临时保存，关闭预览后清空。</small>
    </>
  )
}
const sheetNames = {
  draft: '确认需求',
  milestone: '新建版本',
  issue: 'GitHub Issue',
  start: '启动里程碑',
  task: '执行任务',
  uiDesign: 'UI 设计',
  accept: '验收候选',
  release: '合入与定版',
  decide: '调整需求',
  report: '独立验收',
  preview: '候选预览',
  commit: '提交详情',
  version: '版本详情',
}
function Sheet({ p, modal, show, act, busy, close, err }) {
  const [name, x] = modal,
    v = p.v
  const [undo, revert] = S('keep')
  const [direction, setDirection] = S(v?.uiDirection || '')
  const [text, set] = S(''),
    [extra, load] = S(null),
    [engine, who] = S('dsh')
  const [form, setForm] = S({
    title: x?.title || '',
    body: x?.body || '',
    m: name === 'draft' ? '' : (x?.milestone ?? p.milestones.find((x) => x.state === 'open')?.number ?? ''),
    criteria: name === 'draft' ? x.checks.join('\n') : '',
    kind: x?.kind || 'feature',
    parent: '',
    goal: '',
  })
  const change = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const doIt = (op, args = {}) => act(op, args, true)
  E(() => {
    const op = name === 'commit' ? 'diff' : name === 'preview' ? 'preview' : null
    if (op)
      api({ pid: p.id, op, sha: x?.sha })
        .then(load)
        .catch((e) => load(e.message))
  }, [])
  const picker = (
    <label>
      目标版本
      <select value={form.m} onChange={change('m')}>
        <option value="">未排期</option>
        {p.milestones
          .filter((m) => m.state === 'open' || m.number === form.m)
          .map((m) => (
            <option key={m.number} value={m.number}>
              {m.title}
            </option>
          ))}
      </select>
    </label>
  )
  const memo = (
    <textarea
      rows={3}
      value={text}
      onChange={(e) => set(e.target.value)}
      placeholder="描述你希望调整的内容"
    />
  )
  const w = name === 'task' && v?.tasks.find((t) => t.i === x.i)
  const canDesign = v && (v.stage === 'design' || (v.stage === 'designing' && v.error)) &&
    !v.job && !v.drift && !v.paused
  const preview =
    name === 'preview' && extra && typeof extra === 'object'
      ? extra['index.html']
          ?.replace(/<script([^>]*?)src=["'](?:\.?\/)?([^"']+)["']([^>]*?)><\/script>/gi, (s, a, f) =>
            extra[f] ? '<script>' + extra[f] + '</script>' : '',
          )
          .replace(/<link [^>]*href=["'](?:\.?\/)?([^"']+)["'][^>]*>/gi, (s, f) =>
            extra[f] ? '<style>' + extra[f] + '</style>' : '',
          )
      : null
  return (
    <div
      className="dp-veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <aside
        className="dp-sheet"
        role="dialog"
        aria-label={sheetNames[name]}
      >
        <header>
          <h2>{sheetNames[name]}</h2>
          <Btn icon={X} aria-label="关闭" onClick={close} />
        </header>
        <div className="dp-contents">
          {name === 'draft' && (
            <>
              <p>确认后将在 {p.name} 创建一条需求，只提交下方内容。</p>
              <label>
                标题
                <input maxLength={110} value={form.title} onChange={change('title')} />
              </label>
              <label>
                需求说明
                <textarea rows={5} maxLength={8000} value={form.body} onChange={change('body')} />
              </label>
              <label>
                验收条件（每行一条）
                <textarea rows={5} maxLength={4800} value={form.criteria} onChange={change('criteria')} />
              </label>
              {picker}
              <div className="row wrap">
                <Btn onClick={close}>继续讨论</Btn>
                <Btn
                  primary
                  busy={busy}
                  disabled={
                    busy ||
                    !!p.pending ||
                    !form.title.trim() ||
                    !form.body.trim() ||
                    !form.criteria.trim() ||
                    p.draft?.id !== x.id
                  }
                  onClick={() =>
                    doIt('new', {
                      title: form.title,
                      body: form.body,
                      criteria: form.criteria,
                      draftId: x.id,
                      m: form.m,
                    })
                  }
                >
                  创建 GitHub Issue
                </Btn>
              </div>
            </>
          )}
          {name === 'milestone' && (
            <>
              <label>
                版本号
                <input value={form.title} onChange={change('title')} placeholder="v1.0.0" />
              </label>
              <label>
                交付目标
                <textarea value={form.body} onChange={change('body')} />
              </label>
              <div className="row">
                <Btn primary disabled={busy} onClick={() => doIt('milestone', form)}>
                  创建 GitHub Milestone
                </Btn>
              </div>
            </>
          )}
          {name === 'issue' && (
            <>
              {x ? (
                <a href={p.url + '/issues/' + x.n} target="_blank" rel="noreferrer">
                  #{x.n} · 在 GitHub 查看 <ArrowUpRight />
                </a>
              ) : (
                <label>
                  类型
                  <select value={form.kind} onChange={change('kind')}>
                    <option value="feature">需求</option>
                    <option value="bug">Bug</option>
                  </select>
                </label>
              )}
              <label>
                标题
                <input value={form.title} onChange={change('title')} />
              </label>
              {picker}
              {!x && form.kind === 'bug' && (
                <label>
                  关联需求编号
                  <input type="number" onChange={change('parent')} />
                </label>
              )}
              <label>
                说明与验收标准
                <textarea rows={7} value={form.body} onChange={change('body')} />
              </label>
              <div className="row wrap">
                <Btn
                  disabled={busy || !form.title.trim()}
                  primary
                  onClick={() => doIt(x ? 'edit' : 'new', { ...form, n: x?.n })}
                >
                  {x ? '保存到 GitHub' : '创建 Issue'}
                </Btn>
                {x && isOpen(x) && p.history.some((h) => h.r.some((q) => q.n === x.n)) && (
                  <Btn onClick={() => doIt('close', { n: x.n })}>关闭已交付 Issue</Btn>
                )}
              </div>
              {x && (
                <>
                  <h3>相关提交</h3>
                  {p.logs
                    .filter((c) => c.issue === x.n)
                    .map((c) => (
                      <Btn key={c.sha} onClick={() => show('commit', c)}>
                        {short(c.sha)} · {c.title}
                      </Btn>
                    ))}
                </>
              )}
            </>
          )}
          {name === 'version' && (
            <>
              <h2>{x.title}</h2>
              <p>{x.goal?.split('<!--')[0]}</p>
              <a href={p.url + '/milestone/' + x.number} target="_blank" rel="noreferrer">
                打开 Milestone <ArrowUpRight />
              </a>
              {p.issues
                .filter((i) => i.milestone === x.number)
                .map((i) => (
                  <p key={i.n}>
                    <Btn onClick={() => show('issue', i)}>
                      #{i.n} · {i.title}
                    </Btn>
                  </p>
                ))}
              {p.history
                .filter((h) => h.version === x.title)
                .map((h) => (
                  <pre key={h.sha}>{'实际交付 · ' + short(h.sha) + '\n' + h.notes}</pre>
                ))}
            </>
          )}
          {name === 'start' && (
            <>
              {picker}
              <label>
                本次目标
                <textarea rows={4} value={form.goal} onChange={change('goal')} />
              </label>
              <label>
                开发执行器
                <select value={engine} onChange={(e) => who(e.target.value)}>
                  <option value="dsh">DSH 独立会话</option>
                  <option value="codex">Codex CLI</option>
                  <option value="manual">外部 Skill 领取</option>
                </select>
              </label>
              <p title={p.model?.provider}>项目模型：{modelName(p.model)}</p>
              <p>范围为该版本的所有开放 Issue。先确认界面草图和验收条件，再讨论并确认 UI 设计。</p>
              {p.issues
                .filter((i) => isOpen(i) && i.milestone === Number(form.m))
                .map((i) => (
                  <p key={i.n}>
                    #{i.n}　{i.title}
                  </p>
                ))}
              <Btn
                primary
                disabled={busy || !form.goal || !form.m || !p.model}
                onClick={() => doIt('start', { ...form, engine })}
              >
                生成原型
              </Btn>
            </>
          )}
          {name === 'uiDesign' && (
            <>
              {v.uiDesign ? (
                <DesignPreview v={v} />
              ) : (
                <p>可在项目对话里说「总结前面讨论的 UI 设计」，或在这里手动填写设计方向。</p>
              )}
              {canDesign && (
                <>
                  <label>
                    设计方向
                    <textarea
                      rows={4}
                      value={direction}
                      maxLength={1600}
                      placeholder="例如：深色仪表风格，信息优先，保持高对比。也可以请 AI 按需求出一版提案。"
                      onChange={(event) => setDirection(event.target.value)}
                    />
                  </label>
                  {v.uiDesign && direction.trim() !== v.uiDirection && <p>设计方向已改动，请先生成新方案。</p>}
                  <div className="row wrap">
                    <Btn
                      primary={!v.uiDesign}
                      disabled={busy || !direction.trim() || (!v.standalone && !p.model)}
                      onClick={() => doIt('designUI', { direction })}
                    >
                      {v.uiDesign ? '重新生成 UI 方案' : '生成 UI 方案'}
                    </Btn>
                    {v.uiDesign && v.stage === 'design' && (
                      <Btn primary disabled={busy || direction.trim() !== v.uiDirection} onClick={() => doIt('approveUI')}>
                        确认 UI 设计，启动开发与测试设计
                      </Btn>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {name === 'preview' &&
            (preview ? (
              <Frame html={preview} />
            ) : (
              <p>{typeof extra === 'string' ? extra : '正在读取候选版本…'}</p>
            ))}
          {name === 'report' && <Report p={p} show={show} />}
          {name === 'decide' && (
            <>
              <p>按最新 Issue 重新确认原型与验收标准，保留历史版本。</p>
              {memo}
              <Btn primary disabled={busy || !text} onClick={() => doIt('decide', { text })}>
                生成新修订
              </Btn>
            </>
          )}
          {name === 'commit' && (
            <>
              <strong>{x.title}</strong>
              <p>{x.sha}</p>
              {x.revertedBy && <Msg>此变更已由 {short(x.revertedBy)} 撤销，仍保留历史。</Msg>}
              <pre>{extra || '正在读取差异…'}</pre>
              <label>
                更正关联 · Issue 编号
                <input type="number" value={text} onChange={(e) => set(e.target.value)} />
              </label>
              <Btn disabled={!text} onClick={() => doIt('link', { sha: x.sha, n: text })}>
                保存关联
              </Btn>
            </>
          )}
          {name === 'accept' && (
            <>
              <h3>{v.report?.candidate}</h3>
              <p>{v.sha}</p>
              <Report p={p} show={show} />
              <p>确认此候选符合目标。合入主分支为下一步独立操作。</p>
              <Btn primary disabled={busy} onClick={() => doIt('accept', { sha: v.sha })}>
                验收此版本
              </Btn>
            </>
          )}
          {name === 'release' && (
            <>
              <p>
                将已验收的 {short(v.accepted)} 快进合入本地 {p.branch}，创建标签 {v.version}。不自动推送。
              </p>
              <Btn primary disabled={busy} onClick={() => doIt('release', { sha: v.sha })}>
                确认合入并打标签
              </Btn>
            </>
          )}
          {w && (
            <>
              <small>
                W{w.i} · #{w.n} · {states[w.status]}
              </small>
              <h2>{w.title}</h2>
              <p>{w.brief}</p>
              <Msg>{w.error}</Msg>
              {w.status === 'blocked' && <Btn onClick={() => doIt('retry', { i: w.i })}>重试任务</Btn>}
              {w.status === 'manual' && (
                <Btn onClick={() => doIt('retry', { i: w.i, release: true })}>已停止原会话，释放任务</Btn>
              )}
              <h3>执行范围</h3>
              <pre>{w.files.join('\n')}</pre>
              <p>
                {w.engine} {w.session}
              </p>
              <p>{w.dir}</p>
              <p>{w.summary}</p>
              {w.tip && (
                <p>
                  提交 {short(w.tip)} · 集成 {short(w.integrated) || '待处理'}
                </p>
              )}
              <details>
                <summary>本轮上下文</summary>
                <pre>{w.input || '尚未领取'}</pre>
              </details>
              {w.status === 'done' && v.stage !== 'released' && (
                <>
                  <h3>局部纠错</h3>
                  <p>仅重开 {impacted(v, w)}，保留无关改动。新候选必须重新验收。</p>
                  <label>
                    修正方式
                    <select value={undo} onChange={(e) => revert(e.target.value)}>
                      <option value="keep">保留现有改动，继续修正</option>
                      <option value="undo">先撤销这些任务的本次集成，再重新开发</option>
                    </select>
                  </label>
                  {memo}
                  <Btn
                    disabled={!text || busy}
                    onClick={() => doIt('correct', { i: w.i, text, undo: undo === 'undo' })}
                  >
                    {undo === 'undo' ? '撤销并重新开发' : '提交修正'}
                  </Btn>
                </>
              )}
            </>
          )}
          <Msg>{err}</Msg>
          {busy && <p>正在处理…</p>}
        </div>
      </aside>
    </div>
  )
}
function impacted(v, w) {
  const set = new Set([w.i])
  for (const t of v.tasks) if (t.after.some((i) => set.has(i))) set.add(t.i)
  return [...set].map((i) => 'W' + i).join('、')
}

export function App() {
  const [all, setAll] = S(null),
    [p, project] = S(null),
    [pid, pick] = S(''),
    [tab, select] = S(''),
    [modal, open] = S(null),
    [chatPreview, openChatPreview] = S(null),
    [artifact, openArtifact] = S(null),
    [err, msg] = S(''),
    [busy, setBusy] = S(false)
  const current = useRef(''),
    beforeConnect = useRef('all'),
    pending = useRef(false),
    requested = useRef(null),
    generation = useRef(0)

  async function load() {
    const call = ++generation.current
    try {
      const list = await api({ op: 'list' })
      if (call !== generation.current) return
      setAll(list)
      if (!current.current) {
        const last = localStorage.getItem('dsh-pro:last-project')
        current.current = list.find((i) => String(i.id) === last)?.id || list[0]?.id || 'new'
        pick(current.current)
      }
      const key = current.current
      if (list.some((i) => i.id === key)) {
        const fresh = await api({ op: 'get', pid: key })
        if (current.current !== key || call !== generation.current) return
        project(fresh)
        const item = requested.current
        requested.current = null
        if (item && !fresh.blocked) {
          if (
            !list.find((i) => i.id === key)?.items?.some((i) => i.kind === item.kind && i.task === item.task)
          ) {
            msg('这条待确认事项已经处理。')
            return
          }

          if (item.kind === 'draft' && fresh.draft) show('draftPreview')
          if (item.kind === 'uiDesign' && fresh.v?.uiDesign) show('designPreview')
          if (item.kind === 'task') {
            const task = fresh.v?.tasks.find((t) => t.i === item.task && t.status === 'blocked')
            if (task) show('task', task)
          }
          if (['prototypePreview', 'accept', 'release', 'decide'].includes(item.kind) && fresh.v) show(item.kind)
        }
      }
    } catch (e) {
      if (call === generation.current) msg(e.message)
    }
  }
  E(() => {
    load()
    const interval = setInterval(() => {
      if (!pending.current && !document.hidden) load()
    }, 4500)
    return () => clearInterval(interval)
  }, [])
  E(() => {
    function escape(e) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (modal) open(null)
      else if (tab === 'board' && artifact) openArtifact(null)
      else if (tab) select('')
      else if (chatPreview) openChatPreview(null)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [modal, tab, chatPreview, artifact])

  function choose(key, item) {
    if (key === 'new') beforeConnect.current = pid
    else if (key !== 'all') localStorage.setItem('dsh-pro:last-project', key)
    current.current = key
    requested.current = item
    pick(key)
    if (key !== pid) project(null)
    open(null)
    openChatPreview(null)
    openArtifact(null)
    msg('')
    select(item && !['draft', 'uiDesign', 'prototypePreview', 'connection', 'pending'].includes(item.kind) ? 'board' : '')
    load()
  }
  function show(name, val) {
    if (['prototypePreview', 'designPreview', 'draftPreview'].includes(name)) {
      view('')
      open(null)
      openChatPreview(name)
    } else open([name, val])
    msg('')
  }
  function view(tab) {
    openArtifact(null)
    select(tab)
  }
  function showArtifact(id) {
    openArtifact((current) => current === id ? null : id)
  }
  async function act(op, args = {}, dismiss = false) {
    if (pending.current) return
    pending.current = true
    generation.current++
    setBusy(true)
    msg('')
    try {
      const r = await api({
        pid,
        ...args,
        op,
        expected: ['designUI', 'approveUI', 'correct', 'accept', 'release'].includes(op) ? p.rev : undefined,
      })
      if (current.current === pid) {
        project(r)
        if (dismiss) open(null)
        if (['start', 'designUI', 'approveUI'].includes(op)) view('board')
      }
    } catch (e) {
      if (current.current === pid) msg(e.message)
    } finally {
      pending.current = false
      setBusy(false)
      load()
    }
  }
  if (all === null)
    return (
      <div className="dp-ui">
        <Empty title={err || `正在打开${displayName}`}>{err && <Btn onClick={load}>重试</Btn>}</Empty>
      </div>
    )
  if (pid === 'new')
    return (
      <div className="dp-ui">
        <Entry
          back={all.length ? () => choose(beforeConnect.current) : null}
          onConnect={(r) => {
            setAll((prev) => (prev.some((i) => i.id === r.id) ? prev : [...prev, { id: r.id, name: r.name }]))
            choose(r.id)
            project(r)
          }}
        />
      </div>
    )
  const items = all.flatMap((p) => (p.items || []).map((item) => ({ p, item })))
  const canPreview = !tab && p && !p.blocked
  const previewOpen = canPreview && chatPreview === 'prototypePreview' && !!p.v?.html
  const designOpen = canPreview && chatPreview === 'designPreview' && !!p.v?.uiDesign
  const draftOpen = canPreview && chatPreview === 'draftPreview' && !!p.draft
  const artifactStep = tab === 'board' && artifact && p?.v && !p.blocked &&
    milestoneSteps(p.v).find((step) => step.id === artifact)
  return (
    <div className="dp-ui">
      <ProjectHeader
        {...{ all, pid, p, tab, choose, busy, modal }}
        count={items.length}
        view={view}
        sync={() => act('sync')}
        preview={() => show('prototypePreview')}
      />
      <div className={'dp-workspace' + (artifactStep ? ' has-artifact' : '')}>
        <main className="dp-project" key={pid}>
          {!modal && err && (
            <Msg>
              {err}{' '}
              <Btn
                onClick={() => {
                  msg('')
                  load()
                }}
              >
                刷新
              </Btn>
            </Msg>
          )}
          {pid === 'all' ? (
            <div className="dp-body">
              <All items={items} choose={choose} />
            </div>
          ) : !p ? (
            !err && <Empty icon={LoaderCircle} title="正在打开项目" />
          ) : (
            <>
              {p.pending && (
                <Msg>
                  「{p.pending.title}」创建结果待核实，请先同步。
                  <Btn disabled={busy} onClick={() => act('sync')}>
                    同步 GitHub
                  </Btn>
                  <Btn onClick={() => act('cancel')}>已在仓库核对</Btn>
                </Msg>
              )}
              {p.blocked ? (
                <Empty title="请恢复 GitHub 连接">
                  <p>{p.blocked}</p>
                  <Btn onClick={() => act('sync')}>重新验证</Btn>
                </Empty>
              ) : (
                <>
                  <div className="dp-chat-host" hidden={!!tab}>
                    <Chat
                      p={p}
                      show={show}
                      refresh={load}
                      openTab={view}
                      selecting={busy}
                      previewOpen={previewOpen}
                      selectModel={(model, initial = false) => act('selectModel', { model, initial })}
                    />
                  </div>
                  {tab && (
                    <div className="dp-body" key={tab}>
                      <div className="row dp-page-head wrap">
                        <Btn icon={ArrowLeft} onClick={() => view('')}>
                          返回对话
                        </Btn>
                        <span className="space" />
                        {tab === 'issues' && (
                          <Btn primary icon={Plus} onClick={() => show('issue')}>
                            新建 Issue
                          </Btn>
                        )}
                        {tab === 'versions' && (
                          <Btn primary icon={Plus} onClick={() => show('milestone')}>
                            新建版本
                          </Btn>
                        )}
                      </div>
                      {tab === 'board' ? (
                        <Board {...{ p, show, act, busy, artifact, showArtifact }} />
                      ) : (
                        <Browse {...{ p, tab, show }} />
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
        {previewOpen && <PrototypePreview p={p} close={() => openChatPreview(null)} />}
        {designOpen && (
          <StageArtifacts p={p} step={{ id: 'design', label: 'UI 设计' }} close={() => openChatPreview(null)} />
        )}
        {draftOpen && (
          <DraftPreview draft={p.draft} close={() => openChatPreview(null)}
            edit={p.pending ? undefined : () => show('draft', p.draft)}
          />
        )}
        {artifactStep && (
          <StageArtifacts
            key={artifactStep.id}
            step={artifactStep}
            p={p}
            close={() => openArtifact(null)}
            report={artifactStep.id === 'testing' && <Report p={p} />}
            runPreview={() => show('preview')}
          />
        )}
      </div>
      {modal && p && (
        <Sheet key={modal[0]} {...{ p, modal, show, act, busy, err }} close={() => open(null)} />
      )}
    </div>
  )
}
