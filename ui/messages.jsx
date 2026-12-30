import { memo } from 'react'
import {
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  MarkdownText,
  TextShimmer,
  Tooltip,
  UserMessageBubble,
  UserTextRun,
  WebBlock,
  useClipboardCopy,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ChevronRight, Globe } from 'lucide-react'

// These controls and their styles are supplied by the active DSH client.
// Stable labels let MarkdownText keep its incremental parse between deltas.
const labels = {
  code: {
    copyLabel: '复制',
    copiedLabel: '已复制',
    toolbarLabels: { codeLabel: '代码', wrapLabel: '自动换行', unwrapLabel: '取消自动换行' },
  },
  footnotes: '脚注',
}

function CopyMessage({ text }) {
  const { copied, onCopy } = useClipboardCopy(text)
  const label = copied ? '已复制' : '复制'
  return (
    <Tooltip label={label} side="bottom">
      <button type="button" className="dp-message-copy" aria-label={label} onClick={onCopy}>
        {copied ? <IconCheckOutlineRegular /> : <IconCopyOutlineRegular />}
      </button>
    </Tooltip>
  )
}

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })
export const UserMessage = memo(function UserMessage({ text, at }) {
  const sent = at && new Date(at)
  return (
    <div className="dp-native dp-question">
      <UserMessageBubble data-message-bubble="">
        <UserTextRun text={text} />
      </UserMessageBubble>
      <div className="dp-question-actions">
        {sent && Number.isFinite(sent.getTime()) && (
          <time dateTime={sent.toISOString()} title={sent.toLocaleString()}>
            {clock.format(sent)}
          </time>
        )}
        <CopyMessage text={text} />
      </div>
    </div>
  )
})

const webLabels = {
  noResults: '没有找到可引用的网页',
  sourcesTruncated: '仅显示部分结果',
  http: 'HTTP',
  contentTruncated: '内容已截断',
  markdown: labels,
}

const Sources = memo(function Sources({ web }) {
  const count = web.sources.length
  const label = count ? '已搜索 · ' + count + ' 个来源' : '已搜索 · 没有可引用的来源'
  return (
    <details className="dp-web">
      <summary>
        <Globe />
        {label}
        <span>{web.query}</span>
        <ChevronRight />
      </summary>
      <WebBlock kind="search" sources={web.sources} truncated={web.truncated} labels={webLabels} />
    </details>
  )
})

const actionStatus = {
  uiDesign: '正在整理讨论并生成 UI 方案…',
  uiConfirm: '正在核对 UI 方案和里程碑…',
  publishRequirement: '正在核对并登记 GitHub Issue…',
}

export const Reply = memo(function Reply({ text, streaming, organize, action, web }) {
  const status = actionStatus[action] || (organize
    ? '正在整理需求与验收条件…'
    : web?.state === 'preparing'
      ? '正在提取检索词…'
      : web?.state === 'searching'
        ? '正在联网搜索：' + web.query
        : web?.state === 'done'
          ? '正在核对搜索结果…'
          : '正在思考…')
  return (
    <div className="dp-native dp-answer" data-streaming={streaming || undefined}>
      {web?.state === 'done' && <Sources web={web} />}
      {text ? (
        <MarkdownText text={text} streaming={streaming} labels={labels} />
      ) : (
        streaming && <TextShimmer active>{status}</TextShimmer>
      )}
      {!streaming && text && <CopyMessage text={text} />}
    </div>
  )
})
