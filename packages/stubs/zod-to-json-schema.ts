/*
 * `@standard-community/standard-json` (under `hono-openapi`) imports `zod-to-json-schema` inside a
 * try/catch, for Zod 3 schemas. Every schema here is Valibot, but Wrangler still has to resolve the
 * specifier when it bundles, so each app aliases it to this file.
 */
export const zodToJsonSchema = (): never => {
  throw new Error('zod-to-json-schema is stubbed out: only Valibot schemas are supported')
}
