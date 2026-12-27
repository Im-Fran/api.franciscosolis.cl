import type { ServiceBinding } from '@/services'

/**
 * One `Fetcher` per module in the service registry. Declaring it this way means a new entry in
 * `src/services.ts` is a type error until its service binding exists in `wrangler.jsonc`, instead
 * of failing at runtime with an undefined binding.
 */
type Env = Record<ServiceBinding, Fetcher> & {
  /** The deployed tag without its `v`, passed by the deploy workflow. Unset on manual deploys. */
  APP_VERSION?: string
}

export type { Env }
