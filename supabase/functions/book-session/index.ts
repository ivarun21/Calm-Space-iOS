import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { bearerToken, createRateLimiter, JSON_HEADERS, readJsonBody } from '../_shared/guard.ts'
import { isPastKolkataSlot } from '../_shared/bookingTime.ts'

// Any UUID version: legacy profile ids are not all v4.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/
// Registration number / name are optional: some experts have no
// registration number, and the RPC derives both from the profile.
const REQUIRED_STRINGS = [
  'expertId', 'date', 'time', 'idempotencyKey',
] as const

const json = (body: Record<string, unknown>, status: number) => new Response(JSON.stringify(body), {
  status,
  headers: JSON_HEADERS,
})

// Booking attempts are cheap to spam; brake per student account.
const limiter = createRateLimiter(10, 60 * 1000)

const validDate = (value: string) => {
  if (!DATE_PATTERN.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceRoleKey) return json({ error: 'SERVICE_UNAVAILABLE' }, 503)

  const token = bearerToken(req)
  if (!token) return json({ error: 'UNAUTHORIZED' }, 401)

  try {
    const supabase = createClient(url, serviceRoleKey)
    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'UNAUTHORIZED' }, 401)

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('type')
      .eq('id', authData.user.id)
      .single()

    if (profileError || !profile || profile.type === 'ADMIN') return json({ error: 'PERMISSION_DENIED' }, 403)
    if (!limiter.allow(authData.user.id)) return json({ error: 'RATE_LIMITED' }, 429)

    const parsed = await readJsonBody(req, 8192)
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status)
    const body = parsed.body

    if (REQUIRED_STRINGS.some((field) =>
      typeof body[field] !== 'string' ||
      !(body[field] as string).trim() ||
      (body[field] as string).length > 256
    )) {
      return json({ error: 'INVALID_REQUEST' }, 400)
    }
    // Legacy schedule ids may be numeric; the RPC compares id::text, so
    // accept a UUID or a positive integer id and normalize it to text.
    const slotId = typeof body.slotId === 'number' && Number.isSafeInteger(body.slotId) && body.slotId > 0
      ? String(body.slotId)
      : typeof body.slotId === 'string' && body.slotId.trim().length <= 64
        ? body.slotId.trim()
        : null
    if (!slotId ||
        !UUID_PATTERN.test(body.expertId as string) ||
        !UUID_PATTERN.test(body.idempotencyKey as string) ||
        !validDate(body.date as string) ||
        !TIME_PATTERN.test(body.time as string)) {
      return json({ error: 'INVALID_REQUEST' }, 400)
    }
    // Slots are Asia/Kolkata wall-clock times; reject past date/times
    // against IST now, not the server's UTC date.
    if (isPastKolkataSlot(body.date as string, body.time as string)) {
      return json({ error: 'INVALID_REQUEST' }, 400)
    }
    if (body.type !== 'EXPERT' && body.type !== 'PEER') return json({ error: 'INVALID_REQUEST' }, 400)
    if (body.mode !== null && body.mode !== 'online' && body.mode !== 'offline') {
      return json({ error: 'INVALID_REQUEST' }, 400)
    }

    // The RPC must independently verify slot ownership, availability and
    // idempotency. Client fields are never trusted for authorization.
    const { data, error } = await supabase.rpc('book_legacy_session', {
      p_student_id: authData.user.id,
      p_expert_id: body.expertId,
      p_slot_id: slotId,
      p_expert_registration_number: typeof body.expertRegistrationNumber === 'string' ? body.expertRegistrationNumber : '',
      p_expert_name: typeof body.expertName === 'string' ? body.expertName : '',
      p_date: body.date,
      p_time: body.time,
      p_mode: body.mode,
      p_type: body.type,
      p_idempotency_key: body.idempotencyKey,
    })

    if (error) {
      if (error.message.includes('SLOT_ALREADY_BOOKED')) return json({ error: 'SLOT_ALREADY_BOOKED' }, 409)
      if (error.message.includes('INVALID_SLOT')) return json({ error: 'INVALID_SLOT' }, 409)
      if (error.message.includes('STUDENT_PROFILE_INCOMPLETE')) return json({ error: 'STUDENT_PROFILE_INCOMPLETE' }, 422)
      if (error.message.includes('INVALID_BOOKING')) return json({ error: 'INVALID_REQUEST' }, 400)
      throw error
    }

    return json(data ?? {}, 201)
  } catch {
    // Avoid exposing database errors or sensitive booking inputs in logs.
    console.error('book-session failed')
    return json({ error: 'INTERNAL_SERVER_ERROR' }, 500)
  }
})
