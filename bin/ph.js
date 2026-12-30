#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { Engine } from '../core/engine.js'
import { run, check, field } from '../core/system.js'
import { Models } from '../core/model.js'
import { request, serve } from '../core/bridge.js'
import { displayName, pluginId } from '../core/identity.js'

const help = `${displayName} · ${pluginId}
  ph init https://github.com/owner/repo [本地目录]
  ph list | status | next | sync | watch
  ph issue show 32 | version show v1.0.0 | impact D2
  ph claim W01 | report <执行编号> --input result.json
  已选择项目模型时，领取与回传须附 --provider 服务商ID --model 模型ID
  ph serve                       运行独立调度器（配置 DSH_PRO_OLLAMA_MODEL）
  ph milestone v1.0.0 目标 | new feature|bug 标题 --milestone 1 --body 说明
  ph start 1 目标 --engine codex|manual
  ph prototype | approve --input checks.json
  ph ui show | ui draft "设计方向" | ui approve
  ph decide "意见" | correct W01 "修订理由" | retry W01
  ph pause | continue | accept <完整SHA> | release <完整SHA>
  可加 --project owner/repo 或 --project 仓库数字ID，--json 获取机器可读输出。
  本人控制操作需在本机终端通过系统身份验证。领取与回传不需要。
  report 输入为 {"summary":"实现与验证结果"}，approve 输入为 {"32":"一行一条验收条件"}。`
const {
  positionals: [op, a, b],
  values: args,
} = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string' },
    input: { type: 'string' },
    engine: { type: 'string' },
    provider: { type: 'string' },
    model: { type: 'string' },
    body: { type: 'string' },
    milestone: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})
const input = () => {
  check(args.input, '请以 --input 指定 JSON 文件')
  return JSON.parse(readFileSync(args.input, 'utf8'))
}
const number = (x) => Number(String(x).replace(/^[#wd]/i, ''))
const print = (result) =>
  console.log(
    typeof result === 'string' && !args.json ? result : JSON.stringify(result, null, args.json ? 0 : 2),
  )
const summary = (p) => ({
  id: p.id,
  project: p.name,
  model: p.model || p.lastChatModel,
  version: p.v?.version,
  goal: p.v?.goal,
  stage: p.v?.stage,
  blocked: p.blocked || p.v?.error || null,
  paused: p.v?.paused,
  sha: p.v?.sha,
  revision: p.v?.revision,
  tests: p.v?.report?.pass,
  work: p.v?.tasks.map(({ i, n, title, status, engine, model, error, after }) => ({
    task: 'W' + i,
    n,
    title,
    status,
    engine,
    model,
    error,
    after,
  })),
})
async function auth(reason) {
  check(
    process.platform === 'darwin' && process.stdin.isTTY && process.stdout.isTTY,
    '此操作需要本人在 Mac 终端完成，或使用 DSH 控制端。',
  )
  await run('swift', [fileURLToPath(new URL('confirm.swift', import.meta.url)), reason], undefined, {
    timeout: 90000,
  }).catch(() => {
    throw Error('本人确认未完成。可回到 DSH 继续处理。')
  })
}
async function main() {
  if (!op || args.help || op === 'help') return print(help)
  const engine = new Engine({ models: new Models() })
  const via = async (body) => request(body, () => engine.call(body))
  try {
    if (op === 'serve') return await serve(engine)
    if (op === 'init') {
      const live = await engine.call({ op: 'check', url: a }, true)
      await auth('连接 ' + live.name + ' · ' + live.login)
      return print(
        summary(
          await engine.call({ op: 'connect', url: a, repoId: live.id, login: live.login, local: b }, true),
        ),
      )
    }
    const all = await via({ op: 'list' })
    if (op === 'list')
      return print(
        all.map(({ name, id, version, stage, waiting, blocked }) => ({
          id,
          name,
          version,
          stage,
          waiting,
          blocked,
        })),
      )
    const sel = args.project
    const pid = (sel ? all.find((p) => p.id === sel || p.name === sel) : all.length === 1 ? all[0] : null)?.id
    check(pid, all.length ? '请用 --project owner/repo 指定项目。' : '请先使用 ph init 连接 GitHub 仓库。')
    const read = () => via({ op: 'get', pid })
    const p = await read(),
      v = p.v
    const model = { provider: args.provider, id: args.model }
    if (op === 'status') return print(summary(p))
    if (op === 'watch') {
      let rev
      for (;;) {
        const state = await read()
        if (state.rev !== rev) {
          print(summary(state))
          rev = state.rev
        }
        await wait(2500)
      }
    }
    if (op === 'sync') return print(summary(await via({ op, pid })))
    if (op === 'next')
      return print(
        !v || v.stage !== 'develop' || v.paused || p.blocked || v.error
          ? []
          : v.tasks
              .filter((w) => w.status === 'waiting' && w.after.every((i) => v.tasks[i - 1].status === 'done'))
              .map(({ i, title, n, files }) => ({
                task: 'W' + i,
                n,
                title,
                files,
                claimable: v.engine === 'manual',
                model: p.model || p.lastChatModel,
              })),
      )
    if (op === 'issue' && a === 'show') {
      const i = p.issues.find((i) => i.n === number(b))
      check(i, '找不到 Issue。')
      return print({
        ...i,
        related: p.issues.filter((x) => Number(x.ref) === i.n),
        commits: p.logs.filter((x) => x.issue === i.n),
        delivered: p.history.filter((x) => x.r.some((q) => q.n === i.n)).map((x) => x.version),
      })
    }
    if (op === 'version' && a === 'show')
      return print({
        milestone: p.milestones.find((m) => m.title === b),
        delivery: p.history.find((h) => h.version === b),
        release: p.releases.find((r) => r.name === b),
        tag: p.tags.find((t) => t.name === b),
      })
    if (op === 'impact') return print(v?.decisions[number(a) - 1] || null)
    if (op === 'claim') {
      const w = (await via({ op, pid, i: number(a), model })).v.tasks[number(a) - 1]
      return print({ run: w.run, cwd: w.dir, base: w.base, context: w.input, model: w.model })
    }
    if (op === 'report') {
      const w = v?.tasks.find((w) => a && (w.run === a || w.lastRun === a))
      check(w, '无效或已过期的执行编号。')
      return print(summary(await via({ op, pid, i: w.i, run: a, model, summary: input().summary })))
    }
    if (op === 'prototype') return print({ html: v?.html, items: v?.r, revision: v?.revision })
    if (op === 'ui' && (!a || a === 'show'))
      return print({ stage: v?.stage, direction: v?.uiDirection, design: v?.uiDesign, approved: !!v?.uiApproved })
    let values = {}, operation = op
    switch (op) {
      case 'milestone':
        values = { title: a, body: b }
        break
      case 'new':
        values = { kind: a, title: b, body: args.body, m: args.milestone }
        break
      case 'start':
        check(['manual', 'codex'].includes(args.engine), '独立模式请选择 --engine manual 或 codex')
        check(process.env.DSH_PRO_OLLAMA_MODEL, '请先在终端设置 DSH_PRO_OLLAMA_MODEL 并运行 ph serve。')
        values = { m: number(a), goal: b, engine: args.engine, standalone: true }
        break
      case 'approve':
        values = { checks: input() }
        break
      case 'ui':
        if (a === 'draft') {
          operation = 'designUI'
          values = { direction: field(b, '设计方向', 1600) }
        } else {
          check(a === 'approve', '请使用 ph ui show、ph ui draft "设计方向" 或 ph ui approve。')
          operation = 'approveUI'
        }
        break
      case 'correct':
      case 'retry':
        values = { i: number(a), text: b }
        break
      case 'decide':
        values = { text: a }
        break
      case 'pause':
      case 'continue':
        break
      case 'accept':
      case 'release':
        values = { sha: field(a, '候选 SHA', 64) }
        break
      default:
        throw Error('无法识别命令，使用 ph --help 查看说明。')
    }
    await auth([p.name, op, v?.version, a, b].filter(Boolean).join(' · ').slice(0, 180))
    return print(summary(await engine.call({ op: operation, pid, ...values, expected: p.rev }, true)))
  } finally {
    await engine.stop()
    engine.s.close()
  }
}
main().catch((err) => {
  console.error(err.message)
  process.exitCode = 1
})
