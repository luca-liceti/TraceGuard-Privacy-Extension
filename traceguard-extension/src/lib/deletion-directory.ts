/**
 * Bundled account deletion directory.
 *
 * Links, difficulty ratings, and English steps come from JustDeleteMe
 * (jdm-contrib/jdm, MIT license), built into src/assets/deletion-directory.json
 * by scripts/build-deletion-directory.js and copied to assets/ at build time.
 *
 * Classification: Entitlement. The directory only serves a control the user
 * opens from their own footprint. It never prompts, ranks, or recommends a
 * product. TraceGuard cannot close an account or confirm what a site deletes.
 *
 * The JSON is fetched lazily through chrome.runtime.getURL, so the dashboard
 * bundle does not carry the directory. A failed load is not cached, so the
 * next call retries.
 */
import { sanitizeURL } from './sanitize'

export type DeletionDifficulty = 'easy' | 'medium' | 'hard' | 'limited' | 'impossible'

export interface DeletionGuide {
    name: string
    domains: string[]
    url: string
    difficulty: DeletionDifficulty
    notes: string | null
    email: string | null
}

export interface DeletionDirectory {
    /** Domain to guide. The first entry in source order keeps a shared domain. */
    index: Map<string, DeletionGuide>
    /** When the bundled snapshot was captured (Unix ms), or null if unknown. */
    capturedAt: number | null
}

const DIFFICULTIES: readonly DeletionDifficulty[] = ['easy', 'medium', 'hard', 'limited', 'impossible']
const ASSET_PATH = 'assets/deletion-directory.json'

function normalizeHost(value: string): string {
    let host = value.trim().toLowerCase()
    if (!host) return ''
    try {
        if (host.includes('://')) host = new URL(host).hostname
    } catch {
        return ''
    }
    host = host.split('/')[0].split('?')[0].split('#')[0]
    return host.replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '')
}

function parseEntry(raw: unknown): DeletionGuide | null {
    if (!raw || typeof raw !== 'object') return null
    const record = raw as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    const url = sanitizeURL(typeof record.url === 'string' ? record.url : null)
    const difficulty = DIFFICULTIES.includes(record.difficulty as DeletionDifficulty)
        ? record.difficulty as DeletionDifficulty
        : null
    const domains = Array.isArray(record.domains)
        ? record.domains
            .filter((domain): domain is string => typeof domain === 'string')
            .map(normalizeHost)
            .filter(Boolean)
        : []
    if (!name || !url || !difficulty || domains.length === 0) return null
    const notes = typeof record.notes === 'string' && record.notes.trim() ? record.notes.trim() : null
    const email = typeof record.email === 'string' && record.email.trim() ? record.email.trim() : null
    return { name, domains, url, difficulty, notes, email }
}

/**
 * Map every domain to its guide. The first entry in source order keeps a
 * domain that two services share, matching scripts/build-deletion-directory.js.
 */
export function buildDeletionIndex(entries: readonly DeletionGuide[]): Map<string, DeletionGuide> {
    const index = new Map<string, DeletionGuide>()
    for (const entry of entries) {
        for (const domain of entry.domains) {
            const host = normalizeHost(domain)
            if (host && !index.has(host)) index.set(host, entry)
        }
    }
    return index
}

/**
 * Find the guide for a host by its longest matching domain suffix, so
 * www.whatsapp.com and web.whatsapp.com both reach the whatsapp.com entry,
 * while notwhatsapp.com never does.
 */
export function lookupDeletionGuideInIndex(index: Map<string, DeletionGuide>, host: string): DeletionGuide | null {
    const normalized = normalizeHost(host)
    if (!normalized) return null
    const labels = normalized.split('.')
    for (let i = 0; i <= labels.length - 2; i++) {
        const candidate = labels.slice(i).join('.')
        const guide = index.get(candidate)
        if (guide) return guide
    }
    return null
}

let directoryPromise: Promise<DeletionDirectory> | null = null

async function fetchDeletionDirectory(): Promise<DeletionDirectory> {
    const url = chrome.runtime.getURL(ASSET_PATH)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${ASSET_PATH} responded ${response.status}`)
    const data = await response.json() as { capturedAt?: unknown; entries?: unknown }
    if (!Array.isArray(data?.entries)) throw new Error(`${ASSET_PATH} has no entries`)
    const guides: DeletionGuide[] = []
    for (const raw of data.entries) {
        const guide = parseEntry(raw)
        if (guide) guides.push(guide)
    }
    if (guides.length === 0) throw new Error(`${ASSET_PATH} has no valid entries`)
    const parsedCapturedAt = typeof data.capturedAt === 'string' ? Date.parse(data.capturedAt) : NaN
    return {
        index: buildDeletionIndex(guides),
        capturedAt: Number.isFinite(parsedCapturedAt) ? parsedCapturedAt : null,
    }
}

/** Load and index the bundled directory once; a rejection is not cached. */
export function loadDeletionDirectory(): Promise<DeletionDirectory> {
    if (!directoryPromise) {
        directoryPromise = fetchDeletionDirectory().catch(error => {
            directoryPromise = null
            throw error
        })
    }
    return directoryPromise
}
