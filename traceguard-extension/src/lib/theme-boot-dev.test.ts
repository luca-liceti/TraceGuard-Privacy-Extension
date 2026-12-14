import { describe, expect, it } from 'vitest'
import { isThemeBootImport } from './theme-boot-dev'

describe('isThemeBootImport', () => {
    it('matches the CRXJS module request for the boot file', () => {
        expect(isThemeBootImport('/theme-boot.js?import')).toBe(true)
        expect(isThemeBootImport('/theme-boot.js?t=123&import')).toBe(true)
    })

    it('does not match the plain file, a similar name, another path, or a non-GET request', () => {
        expect(isThemeBootImport('/theme-boot.js')).toBe(false)
        expect(isThemeBootImport('/theme-boot.js.bak?import')).toBe(false)
        expect(isThemeBootImport('/src/theme-boot.js?import')).toBe(false)
        expect(isThemeBootImport('/theme-boot.js?important=1')).toBe(false)
        expect(isThemeBootImport('/theme-boot.js?import', 'POST')).toBe(false)
        expect(isThemeBootImport(undefined)).toBe(false)
    })
})
