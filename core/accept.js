import { join, extname } from 'node:path'
import { mkdirSync, existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { check, id } from './system.js'
import { root, git } from './git.js'

export async function snapshot(v) {
  const files = (await git(v.dir, 'ls-tree', '-r', '--name-only', v.sha))
    .split('\n')
    .filter((f) => !f.startsWith('openspec/') && /\.(html|css|m?js|json|svg)$/i.test(f))
  check(files.includes('index.html'), '候选版本缺少 index.html。')
  check(files.length <= 100, '候选包含过多文件，请缩小静态交付范围。')
  const bundle = {}
  let size = 0
  for (const file of files) {
    const src = await git(v.dir, 'show', v.sha + ':' + file)
    size += src.length
    check(size <= 180000, '静态候选超过 180,000 字符，必须缩小审查范围，不能截断检查。')
    bundle[file] = src
  }
  return bundle
}
export async function verifyUI(p, v, bundle, signal) {
  const executablePath =
    process.env.DSH_PRO_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  check(existsSync(executablePath), '隔离条件未满足：需要本机 Chrome。')
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    chromiumSandbox: true,
    args: ['--disable-background-networking'],
  })
  const dir = join(root(p), 'proof')
  mkdirSync(dir, { recursive: true })
  const results = []
  try {
    for (const c of v.cases) {
      signal.throwIfAborted()
      const ctx = await browser.newContext({
        serviceWorkers: 'block',
        acceptDownloads: false,
        viewport: { width: 1180, height: 780 },
        locale: 'zh-CN',
      })
      const base = 'https://candidate.invalid'
      const types = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
      }
      await ctx.route('**/*', (r) => {
        const u = new URL(r.request().url()),
          file = u.pathname.slice(1) || 'index.html'
        if (u.origin !== base || !Object.hasOwn(bundle, file)) return r.abort()
        return r.fulfill({
          body: bundle[file],
          contentType: types[extname(file)] + ';charset=utf-8',
          headers: {
            'Content-Security-Policy':
              "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
          },
        })
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(4000)
      const result = { n: c.n, title: c.title, criterion: c.criterion, pass: false, proof: id() + '.png' }
      try {
        await page.goto(base, { waitUntil: 'load' })
        for (const [action, label, value] of c.steps) {
          signal.throwIfAborted()
          result.last = [action, label, value].filter(Boolean).join(' · ')
          const text = label && page.getByText(label, { exact: true }).first()
          if (action === 'reload') await page.reload()
          if (action === 'click') await text.click()
          if (action === 'fill')
            await page
              .getByLabel(label, { exact: true })
              .or(page.getByPlaceholder(label, { exact: true }))
              .first()
              .fill(value)
          if (action === 'select')
            await page.getByLabel(label, { exact: true }).selectOption({ label: value })
          if (action === 'see') await text.waitFor({ state: 'visible' })
          if (action === 'absent') await text.waitFor({ state: 'hidden' })
        }
        result.pass = true
      } catch (e) {
        result.error = '未满足：' + result.last + '。' + e.message.split('\n')[0].slice(0, 125)
      }
      await page.screenshot({ path: join(dir, result.proof) })
      results.push(result)
      await ctx.close()
    }
    return results
  } finally {
    await browser.close()
  }
}
