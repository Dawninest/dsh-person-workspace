import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { which, searchPath, check, id } from './system.js'
import { discussWithWeb } from './web.js'
import { displayName, pluginId } from './identity.js'

// Older projects stored their route on the chat turn only. Resolve it before
// the UI is even opened, including for a resumed or externally triggered job.
export const projectModel = (p) => p.model ?? p.dialog?.turns.findLast((t) => t.model)?.model
export const sameModel = (a, b) => !!a && !!b && a.provider === b.provider && a.id === b.id

export class Models {
  constructor(ctx) {
    this.ctx = ctx
    this.local = process.env.DSH_PRO_OLLAMA_MODEL
    this.isolated = Boolean(ctx || this.local)
  }
  async catalog() {
    if (!this.ctx) return this.local ? [{ provider: 'ollama', id: this.local, name: this.local }] : []
    const { llm, agentDefaultModel } = this.ctx
    const selected = agentDefaultModel.currentSelection()
    const providers = await llm.listProviders()
    const groups = await Promise.all(
      providers.map(async ({ id, name: providerName }) => {
        const models = await llm.listModels(id).catch(() => [])
        return models.map(({ provider, id, name }) => ({
          provider,
          id,
          name,
          preferred: selected.provider === provider && selected.model === id,
          providerName,
        }))
      }),
    )
    return groups.flat()
  }
  async resolve(model) {
    const routes = await this.catalog()
    const route = model
      ? routes.find((m) => sameModel(m, model))
      : routes.find((m) => m.preferred) || routes[0]
    check(
      route,
      model
        ? '项目模型 ' + model.provider + ' / ' + model.id + ' 不可用。请返回项目对话，重新选择可用模型。'
        : '请在 DSH 中配置可用模型，然后重新选择。',
    )
    return { provider: route.provider, id: route.id, name: route.name || route.id }
  }
  async text(
    system,
    payload,
    signal,
    dir,
    { model, workflow, onText, onSearch, onActivity } = {},
  ) {
    if (!this.ctx) {
      check(this.local, '隔离条件未满足：请配置 DSH_PRO_OLLAMA_MODEL 并启动本机 Ollama。')
      check(
        !model || sameModel(model, { provider: 'ollama', id: this.local }),
        '本机 Ollama 与项目所选模型不一致，请在 DSH 工作台执行。',
      )
      onActivity?.({ step: 'waiting', model: this.local })
      const result = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model: this.local,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: JSON.stringify(payload) },
          ],
        }),
      })
      const answer = await result.json()
      check(result.ok && answer.message?.content, '本机模型没有返回内容。请检查 Ollama 模型名。')
      return answer.message.content
    }
    const llm = this.ctx.llm
    const route = await this.resolve(model)
    const sessionId = id()
    // A prepared DSH call is single-use. A search and its grounded reply share
    // the selected route and turn, but never re-dispatch a prepared call.
    async function generate(prompt, input, { tools, emit } = {}) {
      const call = await llm.prepareCall(
        { provider: route.provider, model: route.id, ...(workflow ? { maxTokens: 12000 } : {}) },
        signal,
      )
      const user = {
        role: 'user',
        id: id(),
        source: { kind: 'user' },
        content: [{ type: 'text', text: JSON.stringify(input) }],
      }
      let text = ''
      const calls = []
      const blocks = new Map()
      const name = route.name || route.id
      onActivity?.({ step: 'waiting', model: name })
      let processing = false
      for await (const c of call.stream({
        ...call.config,
        system: prompt,
        messages: [user],
        sessionId,
        purpose: pluginId,
        signal,
        ...(tools ? { tools } : {}),
      })) {
        if (c.type === 'reasoning-delta' && !text && !processing) {
          processing = true
          onActivity?.({ step: 'processing', model: name })
        }
        if (c.type === 'text-delta' || (c.type === 'block-end' && c.block.type === 'text')) {
          // DSH treats the final block as authoritative. Some routes emit no deltas.
          const previous = blocks.get(c.index) || ''
          const value = c.type === 'text-delta' ? previous + c.text : c.block.text
          if (value === previous) continue
          blocks.set(c.index, value)
          text = blocks.size === 1 ? value : [...blocks.values()].join('')
          onActivity?.({ step: 'receiving', model: name, chars: text.length })
          emit?.(text)
        }
        if (c.type === 'block-end' && c.block.type === 'tool-call') calls.push(c.block)
        if (c.type === 'finish' && ['error', 'aborted'].includes(c.reason?.kind))
          throw new Error('DSH 模型请求未完成，请检查模型配置和可用额度。')
        if (workflow && c.type === 'finish' && c.reason?.kind === 'max-tokens')
          throw new Error(name + ' 达到输出上限，未能完整返回结果。请缩小本次范围后重试。')
      }
      signal?.throwIfAborted()
      check(text.trim() || (tools && calls.length), name + ' 未返回正文。请检查该模型的可用性后重试。')
      return { text, calls }
    }
    if (onSearch)
      return discussWithWeb({
        web: this.ctx.web,
        provider: route.provider,
        generate,
        system,
        payload,
        signal,
        onText,
        onSearch,
      })
    return (await generate(system, payload, { emit: onText })).text
  }
  async code(w, prompt, signal, record) {
    if (w.engine === 'codex') return codex(w.dir, prompt, signal, false, w.model)
    const sc = this.ctx?.sessionController
    check(sc, '需要在 DSH 主机中启动原生会话，或选择 Codex。')
    const route = await this.resolve(w.model)
    const selection = { provider: route.provider, model: route.id }
    await this.ctx.llm.resolveCallConfig(selection)
    signal.throwIfAborted()
    const { sessionId } = await sc.create({ cwd: w.dir })
    // sessionController.selectModel also overwrites DSH's global default.
    // Pin only this new worker before the first prompt.
    const { agent } = await sc.resolveAgent(sessionId)
    check(agent?.model?.select && agent.model.current, '当前 DSH 无法为开发会话指定项目模型。')
    agent.model.select(selection)
    const selected = agent.model.current()
    check(
      selected?.provider === route.provider && selected.model === route.id,
      '开发会话没有选中项目模型，已停止。',
    )
    await record(sessionId)
    await sc.rename({ sessionId, title: (`${displayName} · #${w.n} ${w.title}`).slice(0, 75) })
    signal.throwIfAborted()
    const cancel = () => {
      void Promise.resolve(sc.cancel({ sessionId })).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      await sc.prompt(
        { sessionId, requestId: id(), content: [{ type: 'text', text: prompt }], mode: 'queue' },
        signal,
      )
      for (;;) {
        await wait(1800, null, { signal })
        const r = await sc.resolveAgent(sessionId)
        check(r.agent, 'DSH 执行会话未连接。')
        if (r.agent.status === 'idle' && !r.agent.inbox?.nextTurn?.length) break
      }
      return 'DSH 会话已结束，已检查工作区变化。'
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
}

export function codex(dir, prompt, signal, readOnly, model) {
  return new Promise((ok, fail) => {
    const args = [
      'exec',
      '--ephemeral',
      '--ignore-user-config',
      ...(model ? ['--model', model.id, '--config', 'model_provider=' + JSON.stringify(model.provider)] : []),
      '--skip-git-repo-check',
      '--sandbox',
      readOnly ? 'read-only' : 'workspace-write',
      '--cd',
      dir,
      '-',
    ]
    const env = {
      PATH: searchPath,
      HOME: process.env.HOME,
      LANG: 'en_US.UTF-8',
      TERM: 'dumb',
      GIT_TERMINAL_PROMPT: '0',
    }
    const cp = spawn(which('codex'), args, { cwd: dir, env, signal, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    cp.stderr.resume()
    cp.stdout.setEncoding('utf8')
    cp.stdout.on('data', (b) => (out = (out + b).slice(-100000)))
    cp.on('error', (err) =>
      fail(new Error(err.code === 'ENOENT' ? '未找到 Codex CLI。' : 'Codex 会话中断。')),
    )
    cp.on('close', (code) =>
      code === 0
        ? ok(out)
        : fail(
            new Error(
              model
                ? 'Codex 未完成，请核对 CLI 是否支持项目服务商和模型：' + model.provider + ' / ' + model.id
                : 'Codex 未完成，请检查登录与工作区权限。',
            ),
          ),
    )
    cp.stdin.on('error', () => {})
    cp.stdin.end(prompt)
  })
}
