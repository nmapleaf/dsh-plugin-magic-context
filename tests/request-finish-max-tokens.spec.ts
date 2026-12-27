/**
 * `agent/request-finish` lowered-cap recovery (DSH 0.4.0-rc.1).
 *
 * LlmRuntime lowers the request's output cap to the remaining context room and
 * reports that cap as `reason.maxTokens` on a `max-tokens` finish. The
 * compaction owner treats that as overflow (compaction-basic retries after
 * recovery); when Magic Context owns `ctx.compaction` it must do the same or
 * the truncated reply ends the turn. A plain cap hit (no `maxTokens`) and a
 * lowered cap while another engine (or nobody) owns compaction pass through.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { ToolCallId, createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import mcDshPlugin, { openStores } from '../src/index.ts'
import { createDetachedSession } from './helpers/session.ts'

const tempDirs: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0).reverse()) {
    try {
      await (ctx.fiber as unknown as { dispose(): Promise<void> }).dispose()
    } catch { /* best effort */ }
  }
  for (const dir of tempDirs.splice(0).reverse()) {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* best effort */ }
  }
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await new Promise(resolve => setTimeout(resolve, 10))
}

async function boot(options: { takeover: boolean }): Promise<{ ctx: Context; dataDir: string }> {
  const dataDir = mkdtempSync(join(tmpdir(), 'mc-finish-'))
  tempDirs.push(dataDir)
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(TokenMeter)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(mcDshPlugin, {
    dataDir,
    registerCompactionEngine: options.takeover,
    policy: { protectedToolResults: 1, executeThreshold: 95, forceThreshold: 99 },
    memory: { enabled: false },
  } as never)
  await settle()
  return { ctx, dataDir }
}

type Detached = ReturnType<typeof createDetachedSession>

function toolSession(id: string): Detached {
  const session = createDetachedSession(id)
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text: 'run the tools' }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [
        { type: 'tool-call', id: ToolCallId('call-1'), name: 'bash', arguments: '{}' },
        { type: 'tool-call', id: ToolCallId('call-2'), name: 'bash', arguments: '{}' },
      ],
      provider: 'mock',
      model: 'mock',
    }),
    stream: [],
  }, { surfaceOp: 'append' })
  for (const callId of ['call-1', 'call-2']) {
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({
        callId: ToolCallId(callId),
        content: [{ type: 'text', text: 'x'.repeat(4000) }],
        isError: false,
      }),
    }, { surfaceOp: 'append' })
  }
  return session
}

function tagToolResults(dataDir: string, sessionId: string): void {
  const stores = openStores(dataDir)
  try {
    for (const callId of ['call-1', 'call-2']) {
      stores.allocateTag(sessionId, { kind: 'tool-result', callId }, Date.now())
    }
  } finally {
    stores.close()
  }
}

type FinishReason = { kind: string; failure?: { code: string; message?: string }; maxTokens?: number }

async function requestFinish(ctx: Context, session: Detached, reason: FinishReason): Promise<{ kind: string }> {
  const decision = await ctx.waterfall(
    'agent/request-finish',
    {
      agent: { session },
      config: { provider: 'mock', model: 'mock' },
      reason,
      signal: { aborted: false },
    } as never,
    async () => ({ kind: 'passthrough' }),
  )
  return decision as unknown as { kind: string }
}

function liveToolTexts(session: Detached): string[] {
  return session.snapshotEvents().flatMap(event => {
    if (event.type !== 'tool/result' || !session.surface.nodes.includes(event.seq)) return []
    return event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : [])
  })
}

describe('agent/request-finish lowered output cap (max-tokens with maxTokens)', () => {
  it('reclaims and retries when the adapter owns compaction', async () => {
    const { ctx, dataDir } = await boot({ takeover: true })
    expect((ctx as unknown as { compaction?: unknown }).compaction).toBeDefined()
    const session = toolSession('mc-finish-cap-owned')
    tagToolResults(dataDir, session.id)
    const before = session.surface.replaceGeneration
    const action = await requestFinish(ctx, session, { kind: 'max-tokens', maxTokens: 2048 })
    expect(action).toEqual({ kind: 'retry' })
    expect(session.surface.replaceGeneration).toBeGreaterThan(before)
    const texts = liveToolTexts(session)
    expect(texts.filter(text => text.startsWith('[dropped §'))).toHaveLength(1)
    expect(texts.filter(text => text.startsWith('xxxx'))).toHaveLength(1)
  })

  it('passes through a plain cap hit and a lowered cap without ownership', async () => {
    const owned = await boot({ takeover: true })
    const plain = toolSession('mc-finish-plain-owned')
    tagToolResults(owned.dataDir, plain.id)
    const plainBefore = plain.surface.replaceGeneration
    expect(await requestFinish(owned.ctx, plain, { kind: 'max-tokens' })).toEqual({ kind: 'passthrough' })
    expect(plain.surface.replaceGeneration).toBe(plainBefore)

    const other = await boot({ takeover: false })
    const lowered = toolSession('mc-finish-lowered-not-owned')
    tagToolResults(other.dataDir, lowered.id)
    const loweredBefore = lowered.surface.replaceGeneration
    expect(await requestFinish(other.ctx, lowered, { kind: 'max-tokens', maxTokens: 2048 })).toEqual({ kind: 'passthrough' })
    expect(lowered.surface.replaceGeneration).toBe(loweredBefore)
  })

  it('still reclaims CONTEXT_WINDOW_EXCEEDED and retries without ownership', async () => {
    const { ctx, dataDir } = await boot({ takeover: false })
    const session = toolSession('mc-finish-overflow-error')
    tagToolResults(dataDir, session.id)
    const before = session.surface.replaceGeneration
    const action = await requestFinish(ctx, session, {
      kind: 'error',
      failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'too long' },
    })
    expect(action).toEqual({ kind: 'retry' })
    expect(session.surface.replaceGeneration).toBeGreaterThan(before)
  })
})
