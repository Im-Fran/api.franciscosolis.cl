/** `node --test scripts/refresh-dev-data.test.mjs`. No install: Node's test runner and SQLite. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { APPS, buildImport, checkDigit, columnsOf, createAnonymizers, createRules, tablesOf } from './refresh-dev-data.mjs'

const rules = createRules(createAnonymizers(Buffer.alloc(32, 1)))

/** The database an app's migrations produce, with the bookkeeping table wrangler adds. */
const migrated = (app) => {
  const db = new DatabaseSync(':memory:')
  const directory = new URL(`../apps/${app}/migrations/`, import.meta.url)
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, directory), 'utf8'))
  }
  db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)')
  return db
}

const refresh = (app, prod, dev) => {
  const { sql } = buildImport({ app, prod, dev, rules })
  dev.exec(`BEGIN; ${sql} COMMIT;`)
  assert.deepEqual(dev.prepare('PRAGMA foreign_key_check').all(), [])
  return (query) => dev.prepare(query).all().map((row) => ({ ...row }))
}

const dump = (db) => JSON.stringify(tablesOf(db).map(({ name }) => db.prepare(`SELECT * FROM "${name}"`).all()))

for (const app of APPS) {
  test(`${app}: every table and column is classified, and nothing classified is gone`, () => {
    const db = migrated(app)
    const tables = tablesOf(db).map((table) => table.name).filter((name) => name !== 'd1_migrations')
    assert.deepEqual(Object.keys(rules[app]).sort(), tables.sort())
    for (const name of tables) {
      const rule = rules[app][name]
      if (rule === 'drop') continue
      const listed = [...rule.keep, ...Object.keys(rule.columns)]
      assert.deepEqual(listed.sort(), columnsOf(db, name).sort(), name)
    }
    // An untouched schema goes through, which covers the drop and create order.
    refresh(app, db, migrated(app))
  })
}

test('auth: personal data is replaced and development clients survive', () => {
  const prod = migrated('auth')
  prod.exec(`
    INSERT INTO users (id, email, name, picture) VALUES
      ('u1', 'Jane.Doe@gmail.com', 'Jane Doe', 'https://x.test/jane.png'),
      ('u2', 'owner@franciscosolis.cl', 'Owner', NULL);
    INSERT INTO identities (id, user_id, provider, provider_account_id, email, profile) VALUES
      ('i1', 'u1', 'magic_link', 'jane.doe@gmail.com', 'jane.doe@gmail.com', '{"name":"Jane Doe"}'),
      ('i2', 'u1', 'google', '109876543210', 'jane.doe@gmail.com', NULL);
    INSERT INTO applications (id, name) VALUES ('third-party', 'Third party');
    UPDATE applications SET redirect_uris = '["https://franciscosolis.cl/cb"]' WHERE id = 'franciscosolis-web';
    INSERT INTO sso_sessions (id, user_id, token_hash, provider, authenticated_at, expires_at)
      VALUES ('s1', 'u1', 'prod-session-hash', 'google', 1, 2);
  `)
  const dev = migrated('auth')
  dev.exec(`
    UPDATE applications SET redirect_uris = '["https://dev.franciscosolis.cl/cb"]' WHERE id = 'franciscosolis-web';
    INSERT INTO users (id, email) VALUES ('dev-user', 'old@franciscosolis.cl');
    INSERT INTO applications (id, name) VALUES ('dev-only', 'Dev only');
    INSERT INTO application_secrets (id, application_id, secret_hash, hint, created_by)
      VALUES ('k1', 'dev-only', 'dev-secret-hash', 'abcd', 'dev-user');
  `)

  const all = refresh('auth', prod, dev)
  const [jane, owner] = all('SELECT email, name, picture FROM users ORDER BY id')
  assert.match(jane.email, /^pruebas-dev\+[0-9a-f]{12}@franciscosolis\.cl$/)
  assert.equal(owner.email, 'owner@franciscosolis.cl')
  assert.equal(jane.picture, null)
  assert.doesNotMatch(dump(dev), /jane|doe|109876543210|prod-session-hash/i)
  assert.equal(all("SELECT provider_account_id AS id FROM identities WHERE provider = 'magic_link'")[0].id, jane.email)

  const clients = Object.fromEntries(all('SELECT * FROM applications').map((row) => [row.id, row]))
  assert.equal(clients['franciscosolis-web'].redirect_uris, '["https://dev.franciscosolis.cl/cb"]')
  assert.equal(clients['franciscosolis-web'].is_active, 1)
  assert.equal(clients['dev-only'].is_active, 1)
  assert.equal(clients['third-party'].is_active, 0)
  assert.deepEqual(all('SELECT secret_hash, created_by FROM application_secrets'), [
    { secret_hash: 'dev-secret-hash', created_by: null },
  ])
})

test('the same address maps to the same value across databases, and digests are switched off', () => {
  const auth = migrated('auth')
  auth.exec("INSERT INTO users (id, email) VALUES ('u1', 'jane@gmail.com')")
  const notifications = migrated('notifications')
  notifications.exec(`
    INSERT INTO recipients (user_id, email, name) VALUES ('u1', 'JANE@gmail.com', 'Jane'), ('u2', 'me@franciscosolis.cl', 'Me');
    INSERT INTO notifications (id, user_id, type, category, data, occurred_at)
      VALUES ('n1', 'u1', 't', 'c', '{"who":"Jane","to":["jane@gmail.com"],"count":3}', 1);
  `)
  const users = refresh('auth', auth, migrated('auth'))
  const all = refresh('notifications', notifications, migrated('notifications'))
  const [jane, me] = all('SELECT email, email_frequency FROM recipients ORDER BY user_id')
  assert.equal(jane.email, users('SELECT email FROM users')[0].email)
  assert.equal(jane.email_frequency, 'never')
  assert.equal(me.email_frequency, 'daily')
  assert.deepEqual(JSON.parse(all('SELECT data FROM notifications')[0].data), {
    who: 'redacted',
    to: [jane.email],
    count: 3,
  })
})

test('custom-apps: a client is unrecognisable and its RUT still validates', () => {
  const prod = migrated('custom-apps')
  prod.exec(`
    INSERT INTO companies (id, legal_name, trade_name, rut, address) VALUES ('c1', 'Panaderia Real SpA', 'Real', '76123456-0', 'Calle Falsa 1');
    INSERT INTO contacts (id, name, emails, phones) VALUES ('p1', 'Juan Real', '["juan@real.cl"]', '["+56911112222"]');
    INSERT INTO apps (id, company_id, name, kind, domain, config_schema)
      VALUES ('a1', 'c1', 'Kiosko Real', 'kiosk', 'real.cl', '{"default":"Real"}');
    INSERT INTO releases (id, app_id, version, channel, platform, arch, object_key, filename, content_type, size_bytes, sha256, signature)
      VALUES ('r1', 'a1', '1.0.0', 'stable', 'linux', 'x64', 'a1/real.deb', 'real.deb', 'application/octet-stream', 1, 'h', 's');
  `)
  const dev = migrated('custom-apps')
  const all = refresh('custom-apps', prod, dev)
  assert.doesNotMatch(dump(dev), /real|juan|76123456|11112222|calle/i)
  const [body, digit] = all('SELECT rut FROM companies')[0].rut.split('-')
  assert.equal(digit, checkDigit(body))
  assert.equal(all('SELECT name FROM apps')[0].name, 'App 1')
})

test('a column nobody classified aborts before anything is written', () => {
  const prod = migrated('cms')
  prod.exec('ALTER TABLE audit_logs ADD COLUMN phone TEXT')
  assert.throws(() => buildImport({ app: 'cms', prod, dev: migrated('cms'), rules }), /audit_logs\.phone/)
})
