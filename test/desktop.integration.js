import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apiHeader, apiPath, pluginId } from '../core/identity.js'

// Use a fresh Desktop host and its own ephemeral parent IPC session.
// No browser token, existing profile, live desktop credential or GitHub account is used.
test(
  'DSH Desktop: authenticate the shell proxy, reject anonymous and cross-origin requests',
  { timeout: 30000 },
  async (t) => {
    const app = '/Applications/DeepSeek Harness.app/Contents'
    const electron = join(app, 'MacOS/DeepSeek Harness')
    const runtime = join(app, 'Resources/app.asar/dsh')
    const plugin = process.env.DSH_PRO_TEST_PLUGIN || fileURLToPath(new URL('../', import.meta.url))
    const tmp = mkdtempSync(join(tmpdir(), pluginId + '-desktop-'))
    const profile = join(tmp, 'profiles', 'desktop')
    mkdirSync(join(profile, 'node_modules'), { recursive: true })
    symlinkSync(resolve(plugin), join(profile, 'node_modules', pluginId), 'dir')
    writeFileSync(join(profile, 'cordis.yml'), '[]\n')
    writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')
    const bundles = [
      '@deepseek-ai/dsh-base',
      '@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-desktop-host',
      pluginId,
    ]
    writeFileSync(
      join(profile, 'package.json'),
      JSON.stringify({
        name: 'dsh-profile-desktop',
        private: true,
        dependencies: { [pluginId]: 'link:' + resolve(plugin) },
        dsh: { profile: { bundles } },
      }),
    )
    const child = fork(
      join(runtime, 'node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js'),
      [runtime, profile, join(app, 'Resources/runtime/primary-runtime')],
      {
        execArgv: [],
        execPath: electron,
        cwd: tmp,
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        env: {
          PATH: process.env.PATH,
          HOME: tmp,
          ELECTRON_RUN_AS_NODE: '1',
          DSH_HOME: tmp,
          DSH_PRO_DIR: join(tmp, 'workbench'),
        },
      },
    )
    const end = once(child, 'exit')
    t.after(async () => {
      if (child.connected) child.send({ type: 'shutdown' })
      const force = setTimeout(() => child.kill(), 4000)
      try {
        await end
      } finally {
        clearTimeout(force)
        rmSync(tmp, { recursive: true, force: true })
      }
    })
    let error = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      error = (error + chunk).slice(-700)
    })
    const secret = randomBytes(32).toString('base64url')
    const url = await new Promise((ok, fail) => {
      child.on('message', (msg) => {
        if (msg.type === 'starting') child.send({ type: 'desktop-auth', secret })
        if (msg.type === 'ready') ok(msg.url)
        if (msg.type === 'fatal') fail(Error(msg.message))
      })
      child.once('error', fail)
      child.once('exit', () => fail(Error('Desktop host did not start: ' + error)))
    })
    assert.equal(new URL(url).hostname, '127.0.0.1')
    const call = (headers = {}) =>
      fetch(new URL(apiPath, url), {
        method: 'POST',
        body: JSON.stringify({ op: 'list' }),
        redirect: 'error',
        headers: { 'content-type': 'application/json', [apiHeader]: '1', ...headers },
      })
    const shell = { cookie: 'dsh-desktop-session=' + secret }
    // The desktop shell checks dsh-app://app and strips Origin before forwarding.
    assert.equal((await call()).status, 401)
    assert.equal((await call({ ...shell, origin: 'https://example.invalid' })).status, 403)
    assert.equal((await call({ ...shell, [apiHeader]: '0' })).status, 403)
    const response = await call(shell)
    const data = await response.json()
    assert.equal(response.status, 200, JSON.stringify(data))
    assert.deepEqual(data, { value: [] })
  },
)
