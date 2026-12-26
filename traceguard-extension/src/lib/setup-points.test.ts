import { describe, expect, it } from 'vitest'

import {
    SETUP_POINTS,
    SETUP_POINTS_TOTAL,
    SETUP_POINT_GROUPS,
    normalizeSetupPointMarks,
    setupGroupItems,
    setupPointsEarned,
} from './setup-points'
import { storage } from './storage'

describe('privacy setup points data', () => {
    it('offers 100 points across nine fixed actions', () => {
        expect(SETUP_POINTS).toHaveLength(9)
        expect(SETUP_POINTS_TOTAL).toBe(100)
        expect(new Set(SETUP_POINTS.map(item => item.id)).size).toBe(9)
    })

    it('places every action in exactly one group and groups total 100', () => {
        const grouped = SETUP_POINT_GROUPS.flatMap(group => group.ids)
        expect(grouped).toHaveLength(SETUP_POINTS.length)
        expect(new Set(grouped)).toEqual(new Set(SETUP_POINTS.map(item => item.id)))
        const groupTotal = SETUP_POINT_GROUPS.reduce(
            (sum, group) => sum + setupGroupItems(group.id).reduce((groupSum, item) => groupSum + item.points, 0),
            0
        )
        expect(groupTotal).toBe(SETUP_POINTS_TOTAL)
    })

    it('keeps only known actions, once each, in display order', () => {
        expect(normalizeSetupPointMarks(['privateSearch', 'contentBlocker', 'privateSearch', 'madeUp']))
            .toEqual(['contentBlocker', 'privateSearch'])
        expect(normalizeSetupPointMarks('contentBlocker')).toEqual([])
        expect(normalizeSetupPointMarks(undefined)).toEqual([])
    })

    it('counts each marked action once and caps the total at 100', () => {
        expect(setupPointsEarned([])).toBe(0)
        expect(setupPointsEarned(['contentBlocker'])).toBe(20)
        expect(setupPointsEarned(['passwordManager', 'privateSearch'])).toBe(20)
        expect(setupPointsEarned(SETUP_POINTS.map(item => item.id))).toBe(100)
    })
})

describe('privacy setup marks storage', () => {
    it('saves and reads known actions in display order', async () => {
        await storage.setSetupPointMarks(['privateSearch', 'contentBlocker'])
        expect(await storage.getSetupPointMarks()).toEqual(['contentBlocker', 'privateSearch'])

        const { setupPointMarks } = await chrome.storage.local.get('setupPointMarks')
        expect(setupPointMarks).toEqual(['contentBlocker', 'privateSearch'])
    })

    it('clears marks when the privacy score is reset', async () => {
        await chrome.storage.local.set({ setupPointMarks: ['contentBlocker'], siteClosures: {} })
        await storage.resetScore()
        expect((await chrome.storage.local.get('setupPointMarks')).setupPointMarks).toBeUndefined()
    })
})
