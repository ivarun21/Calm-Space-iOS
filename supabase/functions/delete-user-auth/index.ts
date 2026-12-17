import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import {
  bearerToken,
  createRateLimiter,
  JSON_HEADERS,
  readJsonBody,
} from '../_shared/guard.ts'
import {
  buildDeletionSteps,
  DELETE_CONFIRMATION,
  userStoragePrefix,
} from '../_shared/deletionPlan.ts'

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

// Destructive endpoint: a tight per-account brake against token abuse.
const limiter = createRateLimiter(3, 60 * 60 * 1000)

// PostgREST codes for "table/relation does not exist" — a table that was
// never deployed holds no user data, so it must not block deletion.
const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205', 'PGRST202'])

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' })

  const token = bearerToken(req)
  if (!token) return json(401, { error: 'UNAUTHORIZED' })

  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return json(503, { error: 'SERVICE_UNAVAILABLE' })

  try {
    const supabase = createClient(url, key)
    // Only the authenticated caller's own account may be deleted.
    // No user-id parameter is accepted from the client.
    const { data: auth, error: authError } = await supabase.auth.getUser(token)
    if (authError || !auth.user) return json(401, { error: 'UNAUTHORIZED' })
    const userId = auth.user.id

    if (!limiter.allow(userId)) return json(429, { error: 'RATE_LIMITED' })

    // Explicit confirmation guards against accidental/replayed calls.
    const parsed = await readJsonBody(req, 1024)
    if (!parsed.ok) return json(parsed.status, { error: parsed.error })
    if (parsed.body.confirm !== DELETE_CONFIRMATION) {
      return json(400, { error: 'CONFIRMATION_REQUIRED' })
    }

    // Registration number keys legacy rows (locations, old community
    // posts). Read it before the profile row is deleted. A missing
    // profile (retry after partial failure) must not block deletion.
    const { data: profile } = await supabase
      .from('profiles')
      .select('registration_number')
      .eq('id', userId)
      .maybeSingle()
    const rawReg = profile?.registration_number
    const registrationNumber =
      typeof rawReg === 'number' && Number.isFinite(rawReg) ? rawReg : null

    // 1) Storage: sweep the user's own media folder, including orphaned
    //    uploads that no post references any more.
    const prefix = userStoragePrefix(userId)
    const { data: objects, error: listError } = await supabase.storage
      .from('media')
      .list(prefix, { limit: 1000 })
    if (listError) {
      console.error('delete-user-auth storage list failed')
      return json(500, { error: 'ACCOUNT_DELETION_FAILED' })
    }
    const paths = (objects ?? [])
      .map((object: { name: string }) => `${prefix}/${object.name}`)
      .filter((path: string) => !path.endsWith('/'))
    if (paths.length > 0) {
      const { error: removeError } = await supabase.storage
        .from('media')
        .remove(paths)
      if (removeError) {
        console.error('delete-user-auth storage remove failed')
        return json(500, { error: 'ACCOUNT_DELETION_FAILED' })
      }
    }

    // 2) User-content rows across every evidenced table. Any real
    //    failure aborts BEFORE the auth user is deleted, so the user
    //    can simply retry — never a half-deleted, un-retryable account.
    for (const step of buildDeletionSteps(userId, registrationNumber)) {
      for (const filter of step.filters) {
        const { error } = await supabase
          .from(step.table)
          .delete()
          .eq(filter.column, filter.value)
        if (error && !MISSING_TABLE_CODES.has(error.code ?? '')) {
          console.error('delete-user-auth table cleanup failed')
          return json(500, { error: 'ACCOUNT_DELETION_FAILED' })
        }
      }
    }

    // 3) Auth user last.
    const { error: deletionError } =
      await supabase.auth.admin.deleteUser(userId)
    if (deletionError) {
      console.error('delete-user-auth failed')
      return json(500, { error: 'ACCOUNT_DELETION_FAILED' })
    }

    return json(200, { success: true, message: 'Account and user data deleted' })
  } catch {
    console.error('delete-user-auth unexpected failure')
    return json(500, { error: 'INTERNAL_SERVER_ERROR' })
  }
})
