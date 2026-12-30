import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseFillRegular,
  IconDataOutlineRegular,
  Input,
  MenuGroup,
  MenuItemButton,
  MenuSurface,
  observeStickyMenuGroups,
} from '@deepseek-ai/dsh-client-ui-primitives/client'

export const route = (m) => JSON.stringify([m.provider, m.id])

function groupModels(models, query) {
  const groups = new Map()
  const term = query.trim().toLowerCase()
  for (const model of models) {
    const { provider, providerName, id, name } = model
    const label = provider === 'deepseek-account' ? 'DeepSeek 账号' : providerName || provider
    if (term && ![name, id, label, provider].some((v) => v.toLowerCase().includes(term))) continue
    if (!groups.has(provider)) groups.set(provider, { provider, label, models: [] })
    groups.get(provider).models.push(model)
  }
  const priority = (key) => (key === 'deepseek-account' ? 0 : key === 'deepseek-official' ? 1 : 2)
  return [...groups.values()].sort((a, b) => priority(a.provider) - priority(b.provider))
}

function Setting({ label, value, onSelect }) {
  return (
    <MenuItemButton onSelect={onSelect}>
      <span className="dp-model-setting">
        {label}
        <span className="dp-truncate">{value}</span>
        <IconChevronRightOutlineRegular size={12} />
      </span>
    </MenuItemButton>
  )
}

function ModelList({ models, selected, choose }) {
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(null)
  const groups = useMemo(() => groupModels(models, query), [models, query])
  const options = groups.flatMap((group) => group.models)
  const search = models.length > 4
  const field = useRef(null)
  const list = useRef(null)
  const id = useId()
  const index = Math.min(highlight ?? Math.max(0, options.indexOf(selected)), options.length - 1)
  useEffect(() => observeStickyMenuGroups(list.current), [groups])
  useLayoutEffect(() => {
    const current = list.current.querySelector('[data-highlighted]')
    if (!search) current?.focus({ preventScroll: true })
    current?.scrollIntoView({ block: 'nearest' })
  }, [index, groups, search])

  function filter(value) {
    setQuery(value)
    setHighlight(0)
  }
  function navigate(e) {
    if (e.nativeEvent.isComposing || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length)
        setHighlight((index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
      field.current?.focus()
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      if (index >= 0 && !e.repeat) choose(options[index])
    }
  }
  let row = 0
  return (
    <div className="dp-model-list" onKeyDown={navigate}>
      {search && (
        <div className="dp-model-search">
          <Input
            ref={field}
            autoFocus
            role="searchbox"
            aria-label="搜索模型"
            placeholder="搜索模型…"
            aria-controls={id}
            aria-activedescendant={index >= 0 ? id + '-' + index : undefined}
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="清空搜索"
              tabIndex={-1}
              onClick={() => {
                filter('')
                field.current.focus()
              }}
            >
              <IconCloseFillRegular size={14} />
            </button>
          )}
        </div>
      )}
      <div id={id} ref={list} className="dp-model-groups scrollable" role="menu" aria-label="模型">
        {groups.map((group) => (
          <MenuGroup key={group.provider} label={group.label}>
            {group.models.map((m) => {
              const i = row++
              return (
                <button
                  type="button"
                  role="menuitemradio"
                  key={route(m)}
                  id={id + '-' + i}
                  title={m.name}
                  aria-checked={m === selected}
                  tabIndex={search ? -1 : 0}
                  data-highlighted={i === index ? '' : undefined}
                  onMouseMove={() => setHighlight(i)}
                  onClick={() => choose(m)}
                >
                  <span className="dp-truncate">{m.name}</span>
                  {m === selected && <IconCheckOutlineRegular size={14} />}
                </button>
              )
            })}
          </MenuGroup>
        ))}
        {!options.length && <div role="status">没有匹配的模型。</div>}
      </div>
    </div>
  )
}

export function ModelPicker({ models, model, busy, onChange, openBoard }) {
  const [pane, setPane] = useState('')
  const trigger = useRef(null)
  const popover = useRef(null)
  const anchor = '--dp-model-' + useId().replace(/[^\w-]/g, '')
  const disabled = busy || !models?.length
  const opened = !!pane && !disabled
  const label = model?.name || (models ? '选择模型' : '正在载入…')

  useEffect(() => {
    if (disabled) setPane('')
  }, [disabled])
  useEffect(() => {
    if (!opened) return
    function outside(e) {
      if (!trigger.current?.contains(e.target) && !popover.current?.contains(e.target)) setPane('')
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [opened])
  useLayoutEffect(() => {
    if (pane === 'team') popover.current?.querySelector('button')?.focus()
  }, [pane])
  function close() {
    setPane('')
    trigger.current?.focus()
  }
  function navigate(e) {
    if (!opened || e.nativeEvent.isComposing) return
    if (e.key === 'Escape' || (e.shiftKey && e.key === 'Tab')) {
      e.preventDefault()
      if (pane === 'root') close()
      else {
        setPane('root')
        trigger.current.focus()
      }
      return
    }
    if (pane !== 'root' || e.defaultPrevented) return
    const rows = [...popover.current.querySelectorAll('[role="menuitem"]')]
    const index = rows.indexOf(document.activeElement)

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const down = e.key === 'ArrowDown'
      rows[
        index < 0 ? (down ? 0 : rows.length - 1) : (index + (down ? 1 : -1) + rows.length) % rows.length
      ].focus()
    } else if (e.key === 'Tab' || e.key === 'ArrowRight') {
      e.preventDefault()
      if (index < 0) rows[0].focus()
      else rows[index].click()
    }
  }

  return (
    <div className="dp-model-picker" onKeyDown={navigate}>
      <button
        ref={trigger}
        style={{ anchorName: anchor }}
        type="button"
        className="dp-picker"
        aria-label="对话模型"
        aria-description={label}
        aria-expanded={opened}
        aria-haspopup="menu"
        title={model ? model.name + ' · ' + (model.providerName || model.provider) : label}
        disabled={disabled}
        onClick={() => setPane(opened ? '' : 'root')}
      >
        <IconDataOutlineRegular className="dp-model-icon" size={16} />
        <span className="dp-truncate">{label}</span>
        <IconChevronDownOutlineRegular className="dp-picker-arrow" size={12} />
      </button>
      {opened &&
        createPortal(
          <MenuSurface
            ref={popover}
            role={pane === 'root' ? 'menu' : 'group'}
            aria-label="模型设置"
            style={{ positionAnchor: anchor }}
            className="dp-model-menu"
          >
            {pane === 'root' && (
              <>
                <Setting label="模型" value={label} onSelect={() => setPane('models')} />
                <Setting label="智能体团队协作" value="关闭" onSelect={() => setPane('team')} />
              </>
            )}
            {pane === 'models' && (
              <ModelList
                models={models}
                selected={model}
                choose={(m) => {
                  onChange(m)
                  close()
                }}
              />
            )}
            {pane === 'team' && (
              <>
                <div className="dp-team-info">
                  需求讨论使用单个模型。进入开发阶段后，工作台会为可并行的任务安排独立会话。
                </div>
                <MenuItemButton
                  onSelect={() => {
                    setPane('')
                    openBoard()
                  }}
                >
                  查看工作看板
                </MenuItemButton>
              </>
            )}
          </MenuSurface>,
          document.body,
        )}
    </div>
  )
}
