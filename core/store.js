import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { data, now, check, id } from './system.js'

export class Store {
  constructor(root = data) {
    mkdirSync(root, { mode: 0o700, recursive: true })
    this.db = new DatabaseSync(join(root, 'workbench.sqlite'))
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,project TEXT,at TEXT,message TEXT,details TEXT);
    CREATE TABLE IF NOT EXISTS leases(name TEXT PRIMARY KEY,holder TEXT,pid INTEGER,until INTEGER);`)
  }
  all() {
    return this.db
      .prepare('SELECT doc FROM projects ORDER BY rowid')
      .all()
      .map((row) => JSON.parse(row.doc))
  }
  get(key) {
    return JSON.parse(this.db.prepare('SELECT doc FROM projects WHERE id=?').get(String(key))?.doc || 'null')
  }
  events(key) {
    return this.db
      .prepare('SELECT seq,at,message,details FROM events WHERE project=? ORDER BY seq DESC LIMIT 160')
      .all(key)
  }
  save(p, message, details = '') {
    p.rev = (p.rev || 0) + 1
    p.at = now()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare('INSERT INTO projects(id,doc) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc')
        .run(p.id, JSON.stringify(p))
      if (message)
        this.db
          .prepare('INSERT INTO events(project,at,message,details) VALUES(?,?,?,?)')
          .run(p.id, p.at, message, details)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  async locked(name, fn) {
    const holder = id()
    const take = this.db.prepare(
      'INSERT INTO leases VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET holder=excluded.holder,pid=excluded.pid,until=excluded.until WHERE leases.until<?',
    )
    const start = Date.now()
    while (!take.run(name, holder, process.pid, Date.now() + 45000, Date.now()).changes) {
      const current = this.db.prepare('SELECT holder,pid FROM leases WHERE name=?').get(name)
      if (current)
        try {
          process.kill(current.pid, 0)
        } catch (e) {
          if (e.code === 'ESRCH') this.db.prepare('DELETE FROM leases WHERE holder=?').run(current.holder)
        }
      check(Date.now() - start < 15000, '项目正忙，请稍后重试。')
      await new Promise((r) => setTimeout(r, 130))
    }
    const clock = setInterval(
      () => this.db.prepare('UPDATE leases SET until=? WHERE holder=?').run(Date.now() + 45000, holder),
      10000,
    )
    try {
      return await fn()
    } finally {
      clearInterval(clock)
      this.db.prepare('DELETE FROM leases WHERE holder=?').run(holder)
    }
  }
  close() {
    this.db.close()
  }
}
