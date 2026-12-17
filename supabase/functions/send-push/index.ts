import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { acceptedPushTickets } from './tickets.ts'
import { bearerToken, createDedupe, createRateLimiter, JSON_HEADERS, readJsonBody } from '../_shared/guard.ts'

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EXPO_TOKEN_PATTERN = /^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$/
const MAX_MESSAGE_AGE_MS = 15 * 60 * 1000

const json = (status: number, result: Record<string, unknown>) =>
  new Response(JSON.stringify(result), { status, headers: JSON_HEADERS })

// One push per message, and a per-sender brake against notification spam.
const limiter = createRateLimiter(60, 60 * 1000)
const firstPushForMessage = createDedupe(MAX_MESSAGE_AGE_MS)

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' })

  const token = bearerToken(req)
  if (!token) return json(401, { error: 'UNAUTHORIZED' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json(503, { error: 'SERVICE_UNAVAILABLE' })

  try {
    const supabase = createClient(url, serviceKey)
    const { data: auth, error: authError } = await supabase.auth.getUser(token)
    if (authError || !auth.user) return json(401, { error: 'UNAUTHORIZED' })

    if (!limiter.allow(auth.user.id)) return json(429, { error: 'RATE_LIMITED' })

    const parsed = await readJsonBody(req, 4096)
    if (!parsed.ok) return json(parsed.status, { error: parsed.error })
    const { userIds, data } = parsed.body

    // Announcement / booking events: only the row id travels. The
    // server verifies the row and the actor, resolves recipients
    // itself and uses fixed private-safe text.
    const event = (typeof data === 'object' && data !== null && !Array.isArray(data))
      ? data as Record<string, unknown> : null
    if (event && (event.type === 'announcement' || event.type === 'booking')) {
      if (typeof event.id !== 'string' || !UUID_PATTERN.test(event.id)) {
        return json(400, { error: 'INVALID_REQUEST' })
      }
      let recipientIds: string[] = []
      let title = 'Calm Space'
      let body = 'You have a new update'
      let channelId = 'default'
      if (event.type === 'announcement') {
        const { data: row, error } = await supabase.from('notifications')
          .select('sender_id, receiver_type, created_at').eq('id', event.id).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || row.sender_id !== auth.user.id) return json(403, { error: 'PERMISSION_DENIED' })
        const age = Date.now() - new Date(row.created_at).getTime()
        if (!Number.isFinite(age) || age < -60_000 || age > MAX_MESSAGE_AGE_MS) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        const audience: Record<string, string[]> = {
          ALL: ['STUDENT', 'PEER', 'EXPERT', 'ADMIN'],
          STUDENTS: ['STUDENT', 'PEER'],
          PEERS: ['PEER'],
          EXPERTS: ['EXPERT'],
        }
        const types = audience[String(row.receiver_type)] ?? []
        if (!types.length) return json(400, { error: 'INVALID_REQUEST' })
        const { data: profiles, error: pError } = await supabase.from('profiles')
          .select('id').in('type', types).neq('id', auth.user.id).limit(1000)
        if (pError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = (profiles ?? []).map((r: { id: string }) => r.id)
        title = 'New announcement'
        body = 'Open Calm Space to read the latest announcement'
        channelId = 'announcements'
      } else {
        const { data: row, error } = await supabase.from('book_request')
          .select('student_id, expert_id, status, updated_at, created_at')
          .eq('id', event.id).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || (row.student_id !== auth.user.id && row.expert_id !== auth.user.id)) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        const stamp = row.updated_at ?? row.created_at
        const age = Date.now() - new Date(stamp).getTime()
        if (!Number.isFinite(age) || age < -60_000 || age > MAX_MESSAGE_AGE_MS) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        recipientIds = [row.student_id === auth.user.id ? row.expert_id : row.student_id]
        const status = String(row.status).toLowerCase()
        title = status === 'approved' ? 'Session approved'
          : status === 'rejected' ? 'Session update'
          : status === 'cancelled' ? 'Session cancelled'
          : 'New session request'
        body = 'Open Calm Space to see your session'
        channelId = 'bookings'
      }
      if (!firstPushForMessage(`${event.type}:${event.id}:${title}`)) {
        return json(200, { success: true, status: 'duplicate_suppressed' })
      }
      if (!recipientIds.length) return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' })
      const { data: tokenRows, error: dbError } = await supabase.from('push_tokens')
        .select('push_token').in('user_id', recipientIds).limit(1000)
      if (dbError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
      const expoTokens = [...new Set((tokenRows ?? [])
        .map((row: { push_token: unknown }) => row.push_token)
        .filter((v): v is string => typeof v === 'string' && EXPO_TOKEN_PATTERN.test(v)))]
      if (!expoTokens.length) return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' })
      let accepted = 0
      for (let i = 0; i < expoTokens.length; i += 100) {
        const chunk = expoTokens.slice(i, i + 100)
        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk.map(to => ({
            to, sound: 'default', title, body, channelId, priority: 'high',
            data: { type: event.type, id: event.id },
          }))),
        })
        if (!response.ok) return json(502, { error: 'PUSH_PROVIDER_FAILED' })
        let tickets: unknown
        try { tickets = await response.json() } catch {
          return json(502, { error: 'INVALID_PUSH_PROVIDER_RESPONSE' })
        }
        if (!acceptedPushTickets(tickets, chunk.length)) {
          return json(502, { error: 'PUSH_PROVIDER_REJECTED' })
        }
        accepted += chunk.length
      }
      return json(200, { success: true, status: 'accepted', ticketCount: accepted })
    }

    if (!Array.isArray(userIds) || userIds.length !== 1 ||
        typeof userIds[0] !== 'string' || !UUID_PATTERN.test(userIds[0])) {
      return json(400, { error: 'INVALID_RECIPIENT' })
    }

    // Broadcasts require a separately designed privileged policy. Fail closed for now.
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return json(400, { error: 'INVALID_REQUEST' })
    }
    const notification = data as Record<string, unknown>
    if (notification.type !== 'message' || notification.senderId !== auth.user.id) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    if (typeof notification.messageId !== 'string' ||
        !UUID_PATTERN.test(notification.messageId)) {
      return json(400, { error: 'INVALID_MESSAGE' })
    }

    // The request must reference a real, recent message authored by this user
    // for exactly this recipient. Client-supplied title/body are never trusted.
    const { data: message, error: messageError } = await supabase
      .from('messages')
      .select('sender_id, receiver_id, created_at')
      .eq('id', notification.messageId)
      .maybeSingle()
    if (messageError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
    if (!message || message.sender_id !== auth.user.id ||
        message.receiver_id !== userIds[0]) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    const messageAge = Date.now() - new Date(message.created_at).getTime()
    if (!Number.isFinite(messageAge) || messageAge < -60_000 ||
        messageAge > MAX_MESSAGE_AGE_MS) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    // Replaying the same message id must not re-notify the recipient.
    if (!firstPushForMessage(notification.messageId as string)) {
      return json(200, { success: true, status: 'duplicate_suppressed' })
    }

    const { data: tokenRows, error: dbError } = await supabase
      .from('push_tokens')
      .select('push_token')
      .eq('user_id', userIds[0])
      .limit(20)
    if (dbError) return json(503, { error: 'SERVICE_UNAVAILABLE' })

    const expoTokens = [...new Set((tokenRows ?? [])
      .map((row: { push_token: unknown }) => row.push_token)
      .filter((value): value is string => typeof value === 'string' && EXPO_TOKEN_PATTERN.test(value)))]
    if (!expoTokens.length) return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' })

    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      // One message per token gives an independently checkable push ticket.
      body: JSON.stringify(expoTokens.map(to => ({
        to,
        sound: 'default',
        title: 'New message',
        body: 'You have a new message',
        channelId: 'messages', priority: 'high', data: { type: 'message', senderId: auth.user.id },
      }))),
    })
    if (!response.ok) return json(502, { error: 'PUSH_PROVIDER_FAILED' })
    let tickets: unknown
    try {
      tickets = await response.json()
    } catch {
      return json(502, { error: 'INVALID_PUSH_PROVIDER_RESPONSE' })
    }
    if (!acceptedPushTickets(tickets, expoTokens.length)) {
      return json(502, { error: 'PUSH_PROVIDER_REJECTED' })
    }
    // Expo acceptance is not delivery. Receipts must still be checked later.
    return json(200, { success: true, status: 'accepted', ticketCount: expoTokens.length })
  } catch {
    console.error('send-push failed')
    return json(500, { error: 'INTERNAL_SERVER_ERROR' })
  }
})
