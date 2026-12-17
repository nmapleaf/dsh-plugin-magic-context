/**
 * DSH 0.3 detached-session helper for unit tests.
 *
 * `Session.create()` was removed when Session construction moved onto
 * SessionData. These tests want a detached session backed by an in-memory log,
 * with the core requestHeader/requestContext state registered the way the
 * Session Store registers it, so ArraySessionData is bound to the real state
 * registry and adopted through `Session.fromData`.
 */
import { Context } from '@deepseek-ai/cordis'
import { buildSessionHeader, checkSessionLog, SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionStore, { Session } from '@deepseek-ai/dsh-session-store'

const shared = new Context()
await shared.plugin(PersistedSessionDataService)
await shared.plugin(SessionStore)

export function createDetachedSession(id: string, seed?: readonly SessionEvent[]): Session {
  const sid = SessionId(id)
  const log = checkSessionLog(sid, buildSessionHeader(sid), seed, undefined, 'snapshot')
  const data = new ArraySessionData(log, shared.sessionData)
  return Session.fromData(data, { mode: 'create' })
}
