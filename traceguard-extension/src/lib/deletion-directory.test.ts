import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  buildDeletionIndex,
  lookupDeletionGuideInIndex,
  type DeletionGuide,
} from './deletion-directory'

function guide(overrides: Partial<DeletionGuide> = {}): DeletionGuide {
  return {
    name: 'Example',
    domains: ['example.com'],
    url: 'https://example.com/delete',
    difficulty: 'easy',
    notes: null,
    email: null,
    ...overrides,
  }
}

describe('deletion directory lookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('matches the longest domain suffix and never a partial label', () => {
    const index = buildDeletionIndex([
      guide({ name: 'Example', domains: ['example.com'] }),
      guide({ name: 'UK Shop', domains: ['shop.example.co.uk'] }),
      guide({ name: 'Root', domains: ['root.com'] }),
      guide({ name: 'Nested', domains: ['shop.root.com'] }),
    ])

    expect(lookupDeletionGuideInIndex(index, 'example.com')?.name).toBe('Example')
    expect(lookupDeletionGuideInIndex(index, 'www.example.com')?.name).toBe('Example')
    expect(lookupDeletionGuideInIndex(index, 'accounts.example.com')?.name).toBe('Example')
    expect(lookupDeletionGuideInIndex(index, 'shop.example.co.uk')?.name).toBe('UK Shop')
    expect(lookupDeletionGuideInIndex(index, 'www.shop.example.co.uk')?.name).toBe('UK Shop')
    expect(lookupDeletionGuideInIndex(index, 'www.shop.root.com')?.name).toBe('Nested')

    // A suffix collision or a longer unrelated domain must not match.
    expect(lookupDeletionGuideInIndex(index, 'notexample.com')).toBeNull()
    expect(lookupDeletionGuideInIndex(index, 'example.com.evil.net')).toBeNull()
    expect(lookupDeletionGuideInIndex(index, '')).toBeNull()
  })

  it('normalizes a full URL, uppercase host, port, and trailing dot', () => {
    const index = buildDeletionIndex([guide({ domains: ['example.com'] })])

    expect(lookupDeletionGuideInIndex(index, 'https://WWW.Example.com:443/account')?.name).toBe('Example')
    expect(lookupDeletionGuideInIndex(index, 'example.com.')?.name).toBe('Example')
    expect(lookupDeletionGuideInIndex(index, 'http://')).toBeNull()
    expect(lookupDeletionGuideInIndex(index, '   ')).toBeNull()
  })

  it('keeps the first service when two entries share a domain', () => {
    const index = buildDeletionIndex([
      guide({ name: 'First', domains: ['shared.com'] }),
      guide({ name: 'Second', domains: ['shared.com', 'second.com'] }),
    ])

    expect(lookupDeletionGuideInIndex(index, 'shared.com')?.name).toBe('First')
    expect(lookupDeletionGuideInIndex(index, 'second.com')?.name).toBe('Second')
  })

  it('loads once, drops malformed entries, reads the capture date, and retries after a failure', async () => {
    vi.resetModules()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { loadDeletionDirectory: load } = await import('./deletion-directory')

    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await expect(load()).rejects.toThrow('offline')

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        capturedAt: '2026-12-22T00:00:00.000Z',
        entries: [
          { name: 'Bad URL', domains: ['bad.com'], url: 'javascript:alert(1)', difficulty: 'easy' },
          { name: 'Bad difficulty', domains: ['odd.com'], url: 'https://odd.com', difficulty: 'unknown' },
          { name: 'Good', domains: ['good.com'], url: 'https://good.com/delete', difficulty: 'medium' },
        ],
      }),
    })
    const directory = await load()
    expect(directory.index.get('good.com')?.name).toBe('Good')
    expect(directory.index.has('bad.com')).toBe(false)
    expect(directory.index.has('odd.com')).toBe(false)
    expect(directory.capturedAt).toBe(Date.parse('2026-12-22T00:00:00.000Z'))

    await load()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith('chrome-extension://test-id/assets/deletion-directory.json')
  })
})

describe('bundled deletion directory', () => {
  const raw = JSON.parse(
    readFileSync(join(process.cwd(), 'src/assets/deletion-directory.json'), 'utf8')
  ) as {
    source: string
    sourceUrl: string
    license: string
    capturedAt: string
    entries: { name: string; domains: string[]; url: string; difficulty: string; notes?: string; email?: string }[]
  }

  it('ships a validated snapshot of the MIT-licensed JustDeleteMe data', () => {
    expect(raw.source).toBe('jdm-contrib/jdm')
    expect(raw.sourceUrl).toContain('jdm-contrib/jdm')
    expect(raw.license).toBe('MIT')
    expect(Number.isFinite(Date.parse(raw.capturedAt))).toBe(true)
    expect(raw.entries.length).toBeGreaterThan(2000)

    for (const entry of raw.entries) {
      expect(entry.name.length).toBeGreaterThan(0)
      expect(entry.domains.length).toBeGreaterThan(0)
      expect(['easy', 'medium', 'hard', 'limited', 'impossible']).toContain(entry.difficulty)
      expect(new URL(entry.url).protocol).toMatch(/^https?:$/)
      for (const domain of entry.domains) {
        expect(domain).toBe(domain.toLowerCase())
        expect(domain.startsWith('www.')).toBe(false)
        expect(domain).not.toContain('/')
      }
      if (entry.email) {
        expect(entry.email).toMatch(
          /^[A-Za-z0-9._'+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
        )
      }
    }
  })

  it('covers well-known services by domain', () => {
    const index = buildDeletionIndex(raw.entries as DeletionGuide[])
    expect(lookupDeletionGuideInIndex(index, 'www.whatsapp.com')?.name).toBe('WhatsApp')
    expect(lookupDeletionGuideInIndex(index, 'facebook.com')?.name).toBe('Facebook')
    expect(lookupDeletionGuideInIndex(index, 'unlisted.example')).toBeNull()
  })
})
