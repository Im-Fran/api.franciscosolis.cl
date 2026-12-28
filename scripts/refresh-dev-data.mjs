#!/usr/bin/env node
/**
 * Replaces the five development D1 databases with an anonymized copy of production.
 *
 *   node scripts/refresh-dev-data.mjs            # remote: what the "Refresh dev data" workflow runs
 *   node scripts/refresh-dev-data.mjs --local    # rehearsal against the local wrangler databases
 *
 * Production is only ever exported. Everything is anonymized in an in-memory SQLite on this machine,
 * and each development database is replaced by one SQL file (drops, schema and rows), which D1
 * imports atomically. All five files are built and applied to a copy of the dev database here
 * before the first remote write.
 *
 * This repository is public, so the workflow logs are too: nothing read from a database is printed.
 */
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const APPS = ['auth', 'cms', 'marketplace', 'notifications', 'custom-apps']
const DOMAIN = '@franciscosolis.cl'
const TEST_MAILBOX = 'pruebas-dev'
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu

/** An error written here, so known not to carry a value read from a database. */
class SafeError extends Error {}

/* ── Anonymizers ───────────────────────────────────────────────────────────── */

const createAnonymizers = (secret = randomBytes(32)) => {
  const hash = (value) => createHmac('sha256', secret).update(String(value)).digest('hex')

  const address = (match) => {
    const lower = match.toLowerCase()
    return lower.endsWith(DOMAIN) ? match : `${TEST_MAILBOX}+${hash(lower).slice(0, 12)}${DOMAIN}`
  }
  // Every address inside a string, so it works on a plain column, a JSON array and a header line.
  // An id (no `@`) comes back unchanged, which is what the `created_by` columns need.
  const email = (value) => (value === null ? null : String(value).replace(EMAIL, address))
  const text = (value) => (value === null || value === '' ? value : 'redacted')
  const opaque = (value) => (value === null ? null : hash(value).slice(0, 32))

  const scrub = (node) => {
    if (typeof node === 'string') return new RegExp(`^${EMAIL.source}$`, 'u').test(node) ? email(node) : 'redacted'
    if (Array.isArray(node)) return node.map(scrub)
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([key, child]) => [email(key), scrub(child)]))
    }
    return node
  }
  // Keys, numbers and booleans survive; every string is replaced.
  const json = (value) => {
    if (value === null) return null
    try {
      return JSON.stringify(scrub(JSON.parse(value)))
    } catch {
      return 'redacted'
    }
  }

  const label = (prefix) => (value) => (value === null ? null : `${prefix} ${hash(value).slice(0, 6)}`)

  return { hash, email, text, opaque, json, label }
}

const checkDigit = (body) => {
  let sum = 0
  let factor = 2
  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * factor
    factor = factor === 7 ? 2 : factor + 1
  }
  const remainder = 11 - (sum % 11)
  return remainder === 11 ? '0' : remainder === 10 ? 'K' : String(remainder)
}

/* ── Classification ────────────────────────────────────────────────────────── */

/**
 * Every table and every column of the five databases. `drop` copies no rows; otherwise `keep` lists
 * the columns copied as they are and every other key is the anonymizer of one column:
 * `(value, row, ordinal) => value`.
 *
 * A table or column missing from here aborts the run (and fails the test in CI), so a migration
 * cannot leak a new column by being forgotten.
 */
const createRules = ({ hash, email, text, opaque, json, label }) => {
  const nil = () => null
  const table = (keep, columns = {}) => ({ keep: keep.split(' '), columns })
  const all = (rule, names) => Object.fromEntries(names.split(' ').map((name) => [name, rule]))
  const person = label('Persona')
  const rut = (_value, row) => {
    const body = String(10_000_000 + (parseInt(hash(row.id).slice(0, 12), 16) % 89_000_000))
    return `${body}-${checkDigit(body)}`
  }

  const audit = table('id event actor_id resource_type resource_id created_at', {
    actor_email: email,
    ...all(nil, 'ip user_agent'),
    metadata: json,
  })
  const ai = table('id kind model input_chars output_chars duration_ms ok created_at', {
    actor_email: email,
    error: text,
  })

  return {
    auth: {
      applications: table(
        'id name description redirect_uris created_at updated_at token_endpoint_auth_method post_logout_redirect_uris grant_types scopes require_pkce allowed_origins',
        // Production clients are copied switched off; the development rows are restored on top.
        { is_active: () => 0 },
      ),
      application_secrets: 'drop',
      settings: 'drop',
      users: table('id email_verified_at locale status last_login_at created_at updated_at', {
        email,
        ...all(person, 'name given_name family_name'),
        picture: nil,
      }),
      identities: table('id user_id provider last_used_at created_at updated_at', {
        provider_account_id: (value) => (value.includes('@') ? email(value) : opaque(value)),
        email,
        profile: nil,
      }),
      roles: table('id application_id slug name description is_default created_at updated_at'),
      permissions: table('id slug name description created_at updated_at'),
      role_permissions: table('role_id permission_id created_at'),
      user_roles: table('user_id role_id granted_by created_at'),
      invitations: table(
        'id application_id role_id invited_by expires_at accepted_at accepted_by_user_id revoked_at created_at updated_at',
        { email },
      ),
      audit_logs: table('id event user_id application_id created_at', {
        ...all(nil, 'ip user_agent'),
        metadata: json,
      }),
      sessions: 'drop',
      sso_sessions: 'drop',
      refresh_tokens: 'drop',
      authorization_requests: 'drop',
      authorization_codes: 'drop',
      magic_link_tokens: 'drop',
      oauth_states: 'drop',
      avatar_uploads: 'drop',
    },
    cms: {
      content_entries: table(
        'id collection slug title subtitle summary body status featured position started_at ended_at url image_url tags data published_at created_at updated_at translations',
        all(email, 'created_by updated_by'),
      ),
      legal_pages: table(
        'id slug title summary body status version effective_at published_at created_at updated_at translations',
        all(email, 'created_by updated_by'),
      ),
      email_templates: table(
        'id slug name description subject html text variables created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      email_messages: table('id template_slug status sent_at created_at', {
        ...all(email, 'to_addresses from_email reply_to sent_by'),
        from_name: person,
        ...all(text, 'subject html text error'),
        message_id: opaque,
      }),
      audit_logs: audit,
      ai_requests: ai,
    },
    marketplace: {
      products: table(
        'id slug name tagline summary status featured position banner_image_url icon_image_url accent_color tabs links overview_body contact_body pricing_mode price_amount suggested_amount pre_release_requires_purchase category view_count download_count translations published_at created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      product_releases: table(
        'id product_id version channel resets_rating view_count download_count title body status released_at links translations published_at created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      product_wiki_pages: table(
        'id product_id parent_id slug title icon body status position translations published_at created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      product_release_files: table(
        'id product_id release_id object_key filename content_type size checksum platform label position status uploaded_at download_count created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      product_release_compatibility: table(
        'id product_id release_id kind name constraint_text optional position created_at updated_at',
        all(email, 'created_by updated_by'),
      ),
      product_reviews: table(
        'id product_id release_id release_version release_channel anchored_at user_id rating title body status hidden_at report_count reply_body reply_at reply_updated_at created_at updated_at',
        { ...all(email, 'email hidden_by reply_by'), author_name: person, hidden_reason: text },
      ),
      product_review_reports: table(
        'id review_id product_id reporter_user_id reason status resolved_at created_at',
        { ...all(email, 'reporter_email resolved_by'), ...all(text, 'note resolution_note') },
      ),
      product_daily_stats: table('id product_id release_id day views downloads created_at updated_at'),
      purchases: table(
        'id product_id product_slug kind user_id status amount currency provider source environment approved_at refunded_at refunded_amount charged_back_at created_at updated_at',
        {
          ...all(email, 'email refunded_by created_by'),
          ...all(opaque, 'external_reference preference_id payment_id refund_id chargeback_id'),
          ...all(text, 'refund_reason note'),
          metadata: nil,
        },
      ),
      sale_vouchers: table(
        'id number purchase_id product_id product_slug product_name kind amount currency source status locale issued_at voided_at sent_count last_sent_at created_at updated_at',
        { ...all(email, 'email issued_by voided_by last_sent_to'), void_reason: text },
      ),
      payment_events: table('id provider topic purchase_id status created_at', {
        ...all(opaque, 'event_id payment_id'),
        payload: nil,
      }),
      download_events: table(
        'id file_id product_id product_slug release_id version channel filename user_id purchase_id paid created_at',
        all(nil, 'ip user_agent'),
      ),
      audit_logs: audit,
      ai_requests: ai,
    },
    notifications: {
      recipients: table('user_id locale category_preferences last_digest_at created_at updated_at', {
        email,
        name: person,
        // Only real team addresses keep their digests: every other one now lands in the test group.
        email_frequency: (value, row) =>
          row.email?.toLowerCase().endsWith(DOMAIN) && !row.email.toLowerCase().startsWith(`${TEST_MAILBOX}+`)
            ? value
            : 'never',
      }),
      notifications: table('id user_id type category url read_at email_status emailed_at occurred_at created_at', {
        data: json,
      }),
      push_subscriptions: 'drop',
    },
    'custom-apps': {
      companies: table('id is_company created_at updated_at', {
        legal_name: (_value, row) => `Empresa ${hash(row.id).slice(0, 6)} SpA`,
        trade_name: (value, row) => (value === null ? null : `Empresa ${hash(row.id).slice(0, 6)}`),
        rut: (value, row) => (value === null ? null : rut(value, row)),
        ...all(nil, 'business_activity address notes'),
        ...all(email, 'created_by updated_by'),
      }),
      contacts: table('id created_at updated_at', {
        name: person,
        emails: email,
        phones: (value) => JSON.stringify(JSON.parse(value).map(() => '+56900000000')),
        ...all(nil, 'address notes'),
        ...all(email, 'created_by updated_by'),
      }),
      company_contacts: table('company_id contact_id roles is_primary created_at'),
      apps: table(
        'id company_id kind presence_mode heartbeat_interval_seconds operating_hours modules state state_until created_at updated_at log_level screenshots_enabled release_public_key update_health_timeout_seconds update_max_failures rollout_pause_rollback_percent rollout_pause_crash_percent support_assignee_id',
        {
          name: (_value, _row, ordinal) => `App ${ordinal}`,
          description: nil,
          domain: (value, _row, ordinal) => (value === null ? null : `app-${ordinal}.example.com`),
          repository_url: (value, _row, ordinal) =>
            value === null ? null : `https://example.com/app-${ordinal}.git`,
          state_message: text,
          // A client's JSON Schema carries its wording and default values.
          config_schema: nil,
          ...all(email, 'support_assignee_email created_by updated_by'),
        },
      ),
      app_keys: 'drop',
      ci_tokens: 'drop',
      installations: table(
        'id app_id platform os_name os_version arch app_version previous_app_version channel status needs_review reviewed_at state_override enrolled_with_key_id enrolled_at last_seen_at access_token_expires_at refresh_token_expires_at revoked_at created_at updated_at log_level_override screenshots_enabled socket_connected_at socket_closed_at rollback_to_version',
        {
          device_id: opaque,
          alias: label('Equipo'),
          hostname: label('host'),
          state_message: text,
          ...all(nil, 'user_agent enrolled_ip last_ip last_snapshot access_token_hash refresh_token_hash'),
          ...all(email, 'reviewed_by revoked_by'),
        },
      ),
      metric_samples: table(
        'id installation_id app_id recorded_at received_at cpu_percent memory_used_bytes memory_total_bytes gpu_percent disk_used_bytes disk_total_bytes net_rx_bytes net_tx_bytes battery_percent battery_charging power_watts source',
      ),
      usage_events: table('installation_id event_id app_id type session_id occurred_at received_at', {
        name: text,
        properties: json,
      }),
      usage_hourly: table('installation_id app_id hour_start online_seconds active_seconds heartbeats'),
      installation_daily: table(
        'installation_id app_id day online_seconds active_seconds cpu_avg cpu_max cpu_p95 memory_avg memory_max memory_p95 gpu_avg gpu_max net_rx_bytes net_tx_bytes battery_min samples events computed_at',
      ),
      heartbeat_log: table('id installation_id app_id received_at app_version active_seconds credited_seconds', {
        ...all(nil, 'ip snapshot'),
      }),
      commands: table('id installation_id app_id type status expires_at delivered_at completed_at created_at', {
        ...all(json, 'payload result'),
        ...all(email, 'created_by cancelled_by'),
      }),
      screenshots: 'drop',
      flags: table('id app_id key scope scope_value created_at updated_at', {
        description: text,
        value: json,
        ...all(email, 'created_by updated_by'),
      }),
      config_versions: table('app_id version created_at', { document: json, note: text, created_by: email }),
      messages: table('id app_id severity display scope scope_value starts_at ends_at created_at updated_at', {
        ...all(text, 'title body'),
        ...all(email, 'created_by updated_by'),
      }),
      message_receipts: table('message_id installation_id seen_at'),
      releases: table(
        'id app_id version channel platform arch status rollout_percent rollout_installations min_version content_type size_bytes sha256 signature published_at status_changed_at created_at updated_at',
        {
          // Both can name the client, and the object itself is not copied to development anyway.
          object_key: (_value, row) => `redacted/${row.id}`,
          filename: (_value, _row, ordinal) => `release-${ordinal}.bin`,
          ...all(text, 'notes status_reason'),
          ...all(email, 'uploaded_by published_by'),
        },
      ),
      release_reports: table('id release_id app_id installation_id status from_version created_at', { detail: text }),
      crash_groups: table(
        'id app_id app_version status occurrences first_seen_at last_seen_at resolved_at',
        { signature: opaque, title: text, resolved_by: email },
      ),
      crash_reports: table('installation_id report_id app_id group_id app_version kind occurred_at received_at', {
        ...all(text, 'message stack'),
        context: json,
      }),
      log_entries: table('installation_id entry_id app_id level severity occurred_at received_at', {
        ...all(text, 'message target'),
        context: json,
      }),
      alert_rules: table(
        'id app_id kind threshold window_minutes enabled silenced_until notify_user_id created_at updated_at',
        { name: text, ...all(email, 'notify_email created_by updated_by') },
      ),
      alerts: table(
        'id rule_id rule_kind app_id installation_id status value occurrences opened_at last_triggered_at acknowledged_at resolved_at notified_at',
        {
          ...all(text, 'rule_name app_name'),
          subject: opaque,
          details: json,
          ...all(email, 'acknowledged_by resolved_by'),
        },
      ),
      tickets: table(
        'id number app_id company_id installation_id status last_message_at last_message_by resolved_at created_at updated_at',
        {
          subject: text,
          requester_name: person,
          context: json,
          ...all(email, 'requester_email resolved_by'),
        },
      ),
      ticket_messages: table('id ticket_id author seen_at created_at', {
        author_name: person,
        author_email: email,
        body: text,
      }),
      contracts: table(
        'id company_id amount currency billing_period starts_on ends_on auto_renew renewal_months notice_days cycle_period included_minutes rollover_enabled rollover_max_minutes rollover_max_cycles overage_rate grace_days grace_allows security_patch_days notice_sent_at lapsed_at cancelled_at created_at updated_at',
        {
          name: label('Contrato'),
          ...all(text, 'grace_message cancel_reason notes'),
          ...all(email, 'cancelled_by created_by updated_by'),
        },
      ),
      contract_apps: table('contract_id app_id'),
      contract_cycles: table(
        'id contract_id starts_on ends_on included_minutes carried carried_minutes status used_minutes overage_minutes overage_amount expired_minutes closed_at billed_at created_at updated_at',
        { ...all(email, 'closed_by billed_by'), billing_reference: text },
      ),
      work_logs: table(
        'id company_id app_id contract_id cycle_id occurred_on minutes kind ticket_id maintenance_id created_at updated_at',
        { description: text, link_url: nil, ...all(email, 'created_by updated_by') },
      ),
      maintenances: table(
        'id app_id company_id kind estimated_minutes release_id installation_ids status sends last_sent_at chosen_window_id scheduled_at auto_applied responded_at rejected_at reminder_sent_at result started_at finished_at work_log_id cancelled_at created_by_id created_at updated_at',
        {
          ...all(text, 'title description rejection_reason cancel_reason'),
          responded_by_name: person,
          result_detail: json,
          ...all(email, 'responded_by closed_by cancelled_by created_by updated_by'),
        },
      ),
      maintenance_windows: table('id maintenance_id starts_at ends_at source position created_at'),
      maintenance_links: 'drop',
      audit_logs: audit,
    },
  }
}

/** Development rows that outlive a refresh, by `database.table`, with the columns to blank. */
const PRESERVE = {
  'auth.applications': { key: 'id', blank: [] },
  // Their authors are development accounts that no longer exist after the copy.
  'auth.application_secrets': { key: 'id', blank: ['created_by'] },
  'auth.settings': { key: 'key', blank: ['updated_by'] },
}

/* ── SQL ───────────────────────────────────────────────────────────────────── */

const quoteName = (name) => `"${name.replaceAll('"', '""')}"`

const literal = (value) => {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString('hex')}'`
  return `'${String(value).replaceAll("'", "''")}'`
}

const tablesOf = (db) =>
  db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'",
    )
    .all()

const columnsOf = (db, table) =>
  db
    .prepare('SELECT name FROM pragma_table_info(?)')
    .all(table)
    .map((column) => column.name)

/** Table names with every parent ahead of the tables that reference it. */
const parentsFirst = (db) => {
  const names = tablesOf(db).map((table) => table.name)
  const ordered = []
  const seen = new Set()
  const visit = (name) => {
    if (seen.has(name) || !names.includes(name)) return
    seen.add(name)
    for (const key of db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?)').all(name)) {
      visit(key.parent)
    }
    ordered.push(name)
  }
  names.forEach(visit)
  return ordered
}

const insert = (table, row) =>
  `INSERT INTO ${quoteName(table)} (${Object.keys(row).map(quoteName).join(', ')}) VALUES (${Object.values(row).map(literal).join(', ')})`

const assertClassified = (app, db, rules) => {
  const missing = []
  for (const { name } of tablesOf(db)) {
    if (name === 'd1_migrations') continue
    const rule = rules[app][name]
    if (!rule) missing.push(name)
    else if (rule !== 'drop') {
      for (const column of columnsOf(db, name)) {
        if (!rule.keep.includes(column) && !rule.columns[column]) missing.push(`${name}.${column}`)
      }
    }
  }
  if (missing.length > 0) {
    throw new SafeError(`${app}: unclassified in scripts/refresh-dev-data.mjs: ${missing.join(', ')}`)
  }
}

/**
 * The SQL that turns `dev` into an anonymized `prod`: drop every dev table, create production's
 * schema, insert its rows and put the preserved dev rows back.
 */
const buildImport = ({ app, prod, dev, rules }) => {
  assertClassified(app, prod, rules)
  const statements = ['PRAGMA defer_foreign_keys = TRUE']
  const counts = {}

  // Children first: a `RESTRICT` key is checked at once, deferred or not.
  for (const name of parentsFirst(dev).reverse()) statements.push(`DROP TABLE ${quoteName(name)}`)

  const tables = tablesOf(prod)
  const order = parentsFirst(prod)
  for (const name of order) statements.push(tables.find((table) => table.name === name).sql)

  for (const name of order) {
    const rule = rules[app][name]
    if (rule === 'drop') continue
    const rows = prod.prepare(`SELECT * FROM ${quoteName(name)} ORDER BY rowid`).all()
    rows.forEach((row, index) => {
      const next = {}
      for (const [column, value] of Object.entries(row)) {
        const anonymize = rule?.columns[column]
        next[column] = anonymize ? anonymize(value, row, index + 1) : value
      }
      statements.push(insert(name, next))
    })
    if (name !== 'd1_migrations') counts[name] = rows.length
  }

  const devTables = new Set(tablesOf(dev).map((table) => table.name))
  for (const name of order) {
    const preserve = PRESERVE[`${app}.${name}`]
    if (!preserve || !devTables.has(name)) continue
    // ponytail: a column that only dev has is reset to its default by the pending migration.
    const columns = columnsOf(prod, name)
    for (const row of dev.prepare(`SELECT * FROM ${quoteName(name)}`).all()) {
      const kept = Object.fromEntries(
        Object.entries(row)
          .filter(([column]) => columns.includes(column))
          .map(([column, value]) => [column, preserve.blank.includes(column) ? null : value]),
      )
      // An upsert, never `REPLACE`: replacing deletes first, and the delete cascades.
      const updates = Object.keys(kept)
        .filter((column) => column !== preserve.key)
        .map((column) => `${quoteName(column)} = excluded.${quoteName(column)}`)
      statements.push(`${insert(name, kept)} ON CONFLICT (${quoteName(preserve.key)}) DO UPDATE SET ${updates.join(', ')}`)
    }
  }

  // Indexes last, so a unique one is checked against the finished rows.
  for (const index of prod.prepare("SELECT sql FROM sqlite_master WHERE type != 'table' AND sql IS NOT NULL").all()) {
    statements.push(index.sql)
  }

  return { sql: statements.map((statement) => `${statement};\n`).join(''), counts }
}

/* ── Wrangler ──────────────────────────────────────────────────────────────── */

const main = (local) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const where = local ? '--local' : '--remote'
  const directory = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'refresh-dev-'))
  const rules = createRules(createAnonymizers())

  // Output is captured and dropped: a failing export can quote rows, and these logs are public.
  const run = (step, args) => {
    try {
      execFileSync('pnpm', args, { cwd: root, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 })
    } catch (error) {
      throw new SafeError(`${step} failed (exit code ${error.status})`)
    }
  }
  const wrangler = (app, step, args) => run(step, ['--filter', app, 'exec', 'wrangler', 'd1', ...args, where])

  const load = (app, database, envArgs) => {
    const file = join(directory, `${database}.sql`)
    wrangler(app, `export of ${database}`, ['export', database, ...envArgs, '--output', file, '--skip-confirmation'])
    const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
    try {
      db.exec(readFileSync(file, 'utf8'))
    } catch (error) {
      throw new SafeError(`loading the export of ${database} failed: ${error.errstr ?? 'unreadable file'}`)
    }
    rmSync(file)
    return db
  }

  try {
    const imports = APPS.map((app) => {
      const source = `franciscosolis_${app.replace('-', '_')}`
      const target = `${source}_dev`
      console.log(`Preparing ${target}`)
      const prod = load(app, source, [])
      const dev = load(app, target, ['--env', 'dev'])
      const { sql, counts } = buildImport({ app, prod, dev, rules })

      // Rehearsal on the copy of dev, foreign keys on: what fails here never reaches D1.
      dev.exec('PRAGMA foreign_keys = ON')
      try {
        dev.exec(`BEGIN; ${sql} COMMIT;`)
      } catch (error) {
        throw new SafeError(`rehearsing the import of ${target} failed: ${error.errstr ?? 'SQL error'}`)
      }

      const file = join(directory, `${target}.import.sql`)
      writeFileSync(file, sql, { mode: 0o600 })
      for (const [table, count] of Object.entries(counts)) console.log(`  ${table}: ${count}`)
      return { app, target, file }
    })

    for (const { app, target, file } of imports) {
      console.log(`Importing ${target}`)
      wrangler(app, `import of ${target}`, ['execute', target, '--env', 'dev', '--file', file, '--yes'])
      run(`migrations of ${target}`, ['--filter', app, 'run', `db:migrate:${local ? 'local' : 'remote'}:dev`])
    }
    console.log('Development data refreshed.')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.includes('--local'))
  } catch (error) {
    // A stray `TypeError` or `JSON.parse` message can quote a production value.
    const message = error instanceof SafeError ? error.message : `${error.name}, details withheld from a public log`
    console.error(`::error::${message}`)
    process.exit(1)
  }
}

export { APPS, buildImport, createAnonymizers, createRules, parentsFirst, tablesOf, columnsOf, checkDigit }
