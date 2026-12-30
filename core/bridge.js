import { createConnection, createServer } from 'node:net'
import { chmodSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { data, check } from './system.js'
import { displayName } from './identity.js'
const addr = join(data, 'ph.sock')
const allowed = new Set(['get', 'list', 'claim', 'report', 'sync'])
export function request(body, local) {
  return new Promise((ok, fail) => {
    const socket = createConnection(addr)
    let out = '',
      sent = false
    socket.once('connect', () => {
      sent = true
      socket.end(JSON.stringify(body))
    })
    socket.setEncoding('utf8')
    socket.on('data', (s) => (out += s))
    socket.on('error', (err) => {
      if (!sent && ['ENOENT', 'ECONNREFUSED', 'ENAMETOOLONG'].includes(err.code)) return ok(local())
      fail(err)
    })
    socket.setTimeout(60000, () => socket.destroy(new Error('调度连接超时，请检查项目状态。')))
    socket.on('end', () => {
      try {
        const result = JSON.parse(out)
        if (result.error) fail(new Error(result.error))
        else ok(result.value)
      } catch {
        fail(Error('调度器未返回有效结果，请核对项目状态。'))
      }
    })
  })
}
export async function serve(engine) {
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    socket.setEncoding('utf8')
    socket.setTimeout(30000, () => socket.destroy())
    socket.on('error', () => {})
    let raw = ''
    socket.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 66000) socket.destroy()
    })
    socket.on('end', async () => {
      if (socket.destroyed) return
      try {
        const body = JSON.parse(raw)
        check(allowed.has(body.op), '普通执行者不允许此操作。')
        const value = await engine.call(body)
        socket.end(JSON.stringify({ value }))
      } catch (e) {
        socket.end(JSON.stringify({ error: e.message }))
      }
    })
  })
  await engine.s.locked('server-init', async () => {
    const online = await request({ op: 'list' }, () => null)
    check(!online, '本机调度器已在线。')
    try {
      unlinkSync(addr)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    await new Promise((ok, fail) => {
      server.once('error', fail)
      server.listen(addr, ok)
    })
    chmodSync(addr, 0o600)
  })
  engine.start()
  console.log(`${displayName}调度器已启动。按 Ctrl+C 停止。`)
  await new Promise((ok) => {
    const stop = () => server.close(ok)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
}
