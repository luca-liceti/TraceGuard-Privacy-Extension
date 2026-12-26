/**
 * Privacy setup points: a fixed, one-time, self-reported checklist.
 *
 * The extension has no `management` permission and cannot see tools or browser
 * settings, so every mark is the user's own statement. The list and total are
 * fixed here so the card, storage, and tests cannot disagree. Points never
 * affect the Privacy Score or either site grade.
 */

export type SetupActionId =
    | 'contentBlocker'
    | 'browserLimits'
    | 'passwordManager'
    | 'filteredDns'
    | 'thirdPartyCookies'
    | 'emailAlias'
    | 'maskedCard'
    | 'closeAccount'
    | 'privateSearch'

export type SetupGroupId = 'trackers' | 'accounts' | 'exposure'

export interface SetupPointItem {
    id: SetupActionId
    points: number
}

export interface SetupPointGroup {
    id: SetupGroupId
    ids: readonly SetupActionId[]
}

/** Dedicated plaintext key in chrome.storage.local. */
export const SETUP_POINTS_STORAGE_KEY = 'setupPointMarks'

/** Fixed one-time actions and their points, in display order. Total: 100. */
export const SETUP_POINTS: readonly SetupPointItem[] = [
    { id: 'contentBlocker', points: 20 },
    { id: 'browserLimits', points: 15 },
    { id: 'passwordManager', points: 15 },
    { id: 'filteredDns', points: 10 },
    { id: 'thirdPartyCookies', points: 10 },
    { id: 'emailAlias', points: 10 },
    { id: 'maskedCard', points: 10 },
    { id: 'closeAccount', points: 5 },
    { id: 'privateSearch', points: 5 },
]

export const SETUP_POINTS_TOTAL = SETUP_POINTS.reduce((sum, item) => sum + item.points, 0)

export const SETUP_POINT_GROUPS: readonly SetupPointGroup[] = [
    { id: 'trackers', ids: ['contentBlocker', 'browserLimits', 'filteredDns'] },
    { id: 'accounts', ids: ['passwordManager', 'emailAlias', 'maskedCard'] },
    { id: 'exposure', ids: ['thirdPartyCookies', 'closeAccount', 'privateSearch'] },
]

const ACTION_IDS = new Set<string>(SETUP_POINTS.map(item => item.id))

export function isSetupActionId(value: unknown): value is SetupActionId {
    return typeof value === 'string' && ACTION_IDS.has(value)
}

/** Keep only known actions, once each, in display order. */
export function normalizeSetupPointMarks(value: unknown): SetupActionId[] {
    if (!Array.isArray(value)) return []
    const present = new Set(value.filter(isSetupActionId))
    return SETUP_POINTS.filter(item => present.has(item.id)).map(item => item.id)
}

/** Points for a set of marked actions. The fixed list caps the result at 100. */
export function setupPointsEarned(marks: Iterable<SetupActionId>): number {
    const marked = new Set(marks)
    return SETUP_POINTS.reduce((sum, item) => sum + (marked.has(item.id) ? item.points : 0), 0)
}

/** Actions in one group, in display order. */
export function setupGroupItems(groupId: SetupGroupId): SetupPointItem[] {
    const group = SETUP_POINT_GROUPS.find(candidate => candidate.id === groupId)
    if (!group) return []
    const ids = new Set<SetupActionId>(group.ids)
    return SETUP_POINTS.filter(item => ids.has(item.id))
}
