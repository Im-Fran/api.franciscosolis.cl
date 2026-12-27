import type { Hono } from 'hono'
import type { Env } from '@/env'

/**
 * The Scalar API reference and client for `/openapi.json`.
 *
 * This page shares its origin with the `/auth` session cookie, so the third-party script is pinned
 * to one version and checked with Subresource Integrity, and the CSP keeps every request on this
 * origin. To upgrade, change the version and recompute both hashes (`test/functional/docs.test.ts`
 * fails on a stale inline one):
 *
 *   curl -s <SCALAR_SRC> | openssl dgst -sha384 -binary | openssl base64 -A
 */
const SCALAR_SRC = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js'
const SCALAR_INTEGRITY = 'sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB'

const BOOT = "Scalar.createApiReference('#app',{url:'/openapi.json',telemetry:false,agent:{disabled:true},mcp:{disabled:true}})"
const BOOT_HASH = 'sha256-yPvg+jjNiP4wDg4AcK6nLL+iTg4WC9IPtFFH5E6RloY='

const CSP = [
  "default-src 'none'",
  `script-src ${SCALAR_SRC} '${BOOT_HASH}'`,
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FranciscoSolis - API reference</title>
</head>
<body>
<div id="app"></div>
<script src="${SCALAR_SRC}" integrity="${SCALAR_INTEGRITY}" crossorigin="anonymous"></script>
<script>${BOOT}</script>
</body>
</html>`

/** Mounts `GET /docs`. */
const registerDocs = (app: Hono<{ Bindings: Env }>) => {
  app.get('/docs', (c) => c.html(PAGE, 200, { 'Content-Security-Policy': CSP }))
}

export { BOOT, registerDocs }
