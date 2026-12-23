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

/**
 * Host without www, port, path, or trailing dot. Accepts a bare hostname or a
 * full URL; returns an empty string when there is nothing usable.
 */
export function normalizeDeletionHost(value: string): string {
    return normalizeHost(value)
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

let indexPromise: Promise<Map<string, DeletionGuide>> | null = null

async function fetchDeletionIndex(): Promise<Map<string, DeletionGuide>> {
    const url = chrome.runtime.getURL(ASSET_PATH)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${ASSET_PATH} responded ${response.status}`)
    const data = await response.json() as { entries?: unknown }
    if (!Array.isArray(data?.entries)) throw new Error(`${ASSET_PATH} has no entries`)
    const guides: DeletionGuide[] = []
    for (const raw of data.entries) {
        const guide = parseEntry(raw)
        if (guide) guides.push(guide)
    }
    if (guides.length === 0) throw new Error(`${ASSET_PATH} has no valid entries`)
    return buildDeletionIndex(guides)
}

/** Load and index the bundled directory once; a rejection is not cached. */
export function loadDeletionIndex(): Promise<Map<string, DeletionGuide>> {
    if (!indexPromise) {
        indexPromise = fetchDeletionIndex().catch(error => {
            indexPromise = null
            throw error
        })
    }
    return indexPromise
}

/** Look up a host in the bundled directory. */
export async function lookupDeletionGuide(host: string): Promise<DeletionGuide | null> {
    const index = await loadDeletionIndex()
    return lookupDeletionGuideInIndex(index, host)
}
