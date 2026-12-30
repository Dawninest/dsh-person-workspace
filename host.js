import { Engine } from './core/engine.js'
import { Models } from './core/model.js'
import { apiHeader, apiPath, pluginId } from './core/identity.js'

export const inject = ['webServer', 'sessionController', 'llm', 'agentDefaultModel', 'web']
export const name = pluginId

function fromWorkbench(req, server, peer) {
  // DSH authenticates every request before dispatching this route.
  if (peer?.principal?.kind !== 'owner' || peer.signal.aborted) return false
  const { host, origin, cookie, authorization } = req.headers
  if (req.method !== 'POST' || req.headers[apiHeader] !== '1') return false
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return false
  if (!['localhost', '127.0.0.1', '[::1]'].some((local) => host === local + ':' + server.port)) return false

  // Browsers must send a same-origin request. Desktop validates dsh-app://app
  // itself, strips Origin, and forwards only its own authenticated session cookie.
  if (origin !== undefined) return origin === server.protocol + '//' + host
  return (
    host === '127.0.0.1:' + server.port &&
    authorization === undefined &&
    typeof cookie === 'string' &&
    /^dsh-desktop-session=[^;\s]+$/.test(cookie)
  )
}

// Use the same authenticated POST as the other project operations. The DSH
// web server passes event streams through without compression or buffering.
function streamReply(engine, body, res, signal) {
  if (typeof body.pid !== 'string' || typeof body.turn !== 'string') throw new Error('无效的对话标识。')
  if (signal.aborted || res.destroyed) return
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-content-type-options': 'nosniff',
  })
  const send = (event) => {
    if (res.destroyed || res.writableEnded) return
    res.write('data: ' + JSON.stringify(event) + '\n\n')
    if (event.done) res.end()
  }
  const off = engine.discussions.subscribe(body.pid, body.turn, send)
  if (res.writableEnded) return
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n')
  }, 15000)
  const close = () => {
    off()
    clearInterval(heartbeat)
    signal.removeEventListener('abort', close)
    if (!res.destroyed && !res.writableEnded) res.end()
  }
  res.once('close', close)
  signal.addEventListener('abort', close, { once: true })
}

export function controller(engine, server) {
  return async (req, res, peer) => {
    const reply = (code, value) => {
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      res.end(JSON.stringify(value))
    }
    if (!fromWorkbench(req, server, peer)) return reply(403, { error: '仅允许从本机工作台访问。' })
    try {
      let size = 0
      const chunks = []
      for await (const b of req) {
        size += b.length
        if (size > 220000) throw new Error('输入过长。')
        chunks.push(b)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (body.op === 'chatStream') return streamReply(engine, body, res, peer.signal)
      const value = await engine.call(body, true)
      reply(200, { value })
    } catch (e) {
      if (res.headersSent) return res.end()
      reply(400, {
        error: String(e.message || e).slice(0, 500),
        code: e.code === 'LOCAL_REPO' ? e.code : undefined,
      })
    }
  }
}
export function apply(ctx) {
  const engine = new Engine({ models: new Models(ctx) })
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: apiPath,
        auth: 'required',
        handler: controller(engine, ctx.webServer),
      }),
    `${pluginId}: local api`,
  )
  ctx.effect(() => {
    engine.start()
    return () => {
      void engine.stop()
    }
  }, `${pluginId}: scheduler`)
}
