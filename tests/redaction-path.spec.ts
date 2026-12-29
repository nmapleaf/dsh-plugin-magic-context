import { afterEach, describe, expect, it, vi } from 'vitest'

describe('sanitizePathString when account lookup fails', () => {
  afterEach(() => {
    vi.resetModules()
    vi.doUnmock('node:os')
    vi.unstubAllEnvs()
  })

  it('skips home and username replacement but keeps standard path rewriting', async () => {
    vi.resetModules()
    vi.stubEnv('HOME', '')
    vi.stubEnv('USERPROFILE', '')
    const homedir = vi.fn(() => {
      throw Object.assign(new Error('user does not exist'), { code: 'ERR_SYSTEM_ERROR' })
    })
    const userInfo = vi.fn(() => {
      throw Object.assign(new Error('user does not exist'), { code: 'ERR_SYSTEM_ERROR' })
    })
    vi.doMock('node:os', () => ({
      homedir,
      userInfo,
    }))
    const { sanitizeDiagnosticText, sanitizePathString } = await import('../src/core/redaction.ts')
    expect(sanitizePathString('/home/alice/secret/key.txt')).toBe('/home/<USER>/secret/key.txt')
    expect(sanitizeDiagnosticText('boot /home/alice/project')).toBe('boot /home/<USER>/project')
    expect(homedir).toHaveBeenCalled()
    expect(userInfo).toHaveBeenCalled()
  })

  it('keeps journal boot logging alive when account lookup throws', async () => {
    vi.resetModules()
    vi.stubEnv('HOME', '')
    vi.stubEnv('USERPROFILE', '')
    vi.doMock('node:os', () => ({
      homedir: () => {
        throw Object.assign(new Error('user does not exist'), { code: 'ERR_SYSTEM_ERROR' })
      },
      userInfo: () => {
        throw Object.assign(new Error('user does not exist'), { code: 'ERR_SYSTEM_ERROR' })
      },
    }))
    const { openJournal } = await import('../src/core/journal.ts')
    const entries: unknown[] = []
    const journal = openJournal({
      stores: {
        appendJournal: (entry) => entries.push(entry),
        listJournal: () => [],
        journalByKind: () => [],
        pruneJournal: () => 0,
        journalBounds: () => ({ rows: 0 }),
      },
      now: () => 0,
    })
    expect(() => journal.info('boot', 'boot /home/alice/project', {
      path: '/home/alice/secret/key.txt',
      tokens: 12,
    })).not.toThrow()
    expect(entries).toHaveLength(1)
    expect((entries[0] as { summary?: string }).summary).toBe('boot /home/<USER>/project')
  })
})
