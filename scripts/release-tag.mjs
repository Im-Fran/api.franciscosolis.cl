#!/usr/bin/env node
// Creates (and optionally pushes) the tag that starts a deploy.
//
//   node scripts/release-tag.mjs 1.4.0          → v1.4.0      (production)
//   node scripts/release-tag.mjs 1.4.0 --dev    → v1.4.0.dev  (development)
//
// Options:
//   --dev        tag for the development deploy (the tag ends in `.dev`)
//   --ref <sha>  commit to tag (default: the tip of origin/dev)
//   --push       push the tag after creating it (asks first unless --yes)
//   --yes        skip the confirmation prompt
//
// The commit must be on origin/dev, exactly what .github/workflows/deploy.yml enforces.
// Tags are immutable (repository ruleset): a tag that was pushed can never be moved or deleted.

import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const fail = (message) => {
  console.error(`error: ${message}`)
  process.exit(1)
}

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const refIndex = args.indexOf('--ref')
const ref = refIndex === -1 ? 'origin/dev' : args[refIndex + 1]
const version = args.find((a, i) => !a.startsWith('--') && (refIndex === -1 || i !== refIndex + 1))

if (!version || (refIndex !== -1 && !ref)) fail('usage: release-tag.mjs <version> [--dev] [--ref <sha>] [--push] [--yes]')
const clean = version.replace(/^v/, '')
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(clean) || clean.endsWith('.dev')) {
  fail(`"${version}" is not a version like 1.4.0 (the .dev suffix comes from --dev)`)
}
const tag = `v${clean}${flag('--dev') ? '.dev' : ''}`

git('fetch', '--quiet', '--tags', 'origin', 'dev')
let sha
try {
  sha = git('rev-parse', '--verify', `${ref}^{commit}`)
} catch {
  fail(`cannot resolve ${ref}`)
}
try {
  git('merge-base', '--is-ancestor', sha, 'origin/dev')
} catch {
  fail(`${sha.slice(0, 7)} is not on origin/dev; merge it first`)
}
if (git('tag', '--list', tag)) fail(`${tag} already exists locally`)
if (git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) fail(`${tag} already exists on origin`)

const subject = git('log', '-1', '--format=%h %s', sha)
console.log(`${tag} → ${flag('--dev') ? 'development' : 'PRODUCTION'}\ncommit ${subject}`)

git('tag', '-a', tag, sha, '-m', tag)
console.log(`created ${tag}`)

if (!flag('--push')) {
  console.log(`push it with: git push origin ${tag}`)
  process.exit(0)
}
if (!flag('--yes')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(`Push ${tag}? A pushed tag starts a deploy and cannot be moved. [y/N] `)
  rl.close()
  if (answer.trim().toLowerCase() !== 'y') {
    console.log(`not pushed; delete it with: git tag -d ${tag}`)
    process.exit(0)
  }
}
git('push', 'origin', tag)
console.log(`pushed ${tag}`)
