import { apiHeader, apiPath } from '../core/identity.js'

function post(data, signal) {
  return fetch(apiPath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [apiHeader]: '1' },
    body: JSON.stringify(data),
    signal,
  })
}

export async function api(data) {
  const resp = await post(data)
  const item = await resp.json().catch(() => ({ error: '无法连接本机工作台，请检查 DSH 服务。' }))
  if (!resp.ok || item.error) throw Object.assign(new Error(item.error || '操作失败。'), { code: item.code })
  return item.value
}

// Start with a snapshot (including any active lookup). A tool preamble may
// be replaced before streaming the final answer. Batch over three paints.
export async function streamTurn(pid, turn, signal, publish) {
  const response = await post({ op: 'chatStream', pid, turn }, signal)
  if (
    !response.ok ||
    !response.headers.get('content-type')?.startsWith('text/event-stream') ||
    !response.body
  )
    throw new Error('对话连接不可用。')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = '',
    web = null,
    buffer = '',
    frame = null
  function schedule(remaining) {
    frame = requestAnimationFrame(() => {
      if (remaining > 1) return schedule(remaining - 1)
      frame = null
      if (!signal.aborted) publish(text, web)
    })
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error('对话连接已中断。')
      buffer += value
      let end
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (!line.startsWith('data: ')) continue
        const event = JSON.parse(line.slice(6))
        if (event.done) {
          if (frame !== null && !signal.aborted) publish(text, web)
          return
        }
        if (typeof event.text === 'string') text = event.text
        else if (typeof event.delta === 'string') text += event.delta
        if ('web' in event) web = event.web
        if (frame === null) schedule(3)
      }
    }
  } finally {
    if (frame !== null) cancelAnimationFrame(frame)
    await reader.cancel().catch(() => {})
  }
}
