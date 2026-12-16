"use client"

import React from "react"
import { SiteDetailsPanel } from "@/components/traceguard/site-details-panel"
import { useSiteCache } from "@/lib/useStorage"
import { getSafetyLevel } from "@/lib/risk-utils"
import type { SiteRiskData } from "@/lib/types"

/**
 * One site details panel for the whole dashboard.
 *
 * The panel used to be owned by `data-table.tsx`, so only the Overview table
 * could open it and every other page had to duplicate the state (or leave its
 * domains dead text). This provider owns a single panel and exposes
 * `openSiteDetails`, so a domain label anywhere in the dashboard opens the same
 * sheet without each page re-wiring it.
 *
 * A caller passes the exact journal row when it has one (`visit`); with just a
 * domain, the provider falls back to the cached analysis, which is what lets the
 * leaderboard and Your Footprint open sites they never loaded a journal row for.
 */

/** The subset of a journal visit the panel needs, so any page can pass one. */
export interface SiteDetailsVisit {
    timestamp: number
    wss: number
    safetyLevel: string
    details?: any
}

export interface SiteDetailsOptions {
    /** Exact journal row to open, when the caller has one. */
    visit?: SiteDetailsVisit | null
    /** Section id to scroll to and highlight, e.g. "inputs" for a PII alert. */
    highlightSection?: string
}

interface SiteDetailsContextValue {
    openSiteDetails: (domain: string, options?: SiteDetailsOptions) => void
    closeSiteDetails: () => void
}

const SiteDetailsContext = React.createContext<SiteDetailsContextValue | null>(null)

/** Turn a cache timestamp, which may be a number or an ISO string, into epoch ms. */
function toTimestamp(value: number | string | undefined | null): number | null {
    if (typeof value === "number") {
        return Number.isFinite(value) && value > 0 ? value : null
    }
    if (typeof value === "string") {
        const parsed = Date.parse(value)
        return Number.isFinite(parsed) ? parsed : null
    }
    return null
}

export function SiteDetailsProvider({ children }: { children: React.ReactNode }) {
    const { siteCache } = useSiteCache()
    const [target, setTarget] = React.useState<{ domain: string } & SiteDetailsOptions | null>(null)
    const [open, setOpen] = React.useState(false)

    const openSiteDetails = React.useCallback((domain: string, options?: SiteDetailsOptions) => {
        setTarget({ domain, ...options })
        setOpen(true)
    }, [])

    const closeSiteDetails = React.useCallback(() => setOpen(false), [])

    const value = React.useMemo(
        () => ({ openSiteDetails, closeSiteDetails }),
        [openSiteDetails, closeSiteDetails]
    )

    const cached: SiteRiskData | undefined = target ? siteCache[target.domain] : undefined
    const visit = target?.visit ?? null

    // The journal row is a snapshot from when the table loaded. Prefer the live
    // cache score so a deep-linked sheet updates when the canonical score
    // changes, and always matches the popup and the side panel. Fall back to the
    // row for sites the cache no longer holds.
    const cachedWss = typeof cached?.wss === "number" ? cached.wss : null
    const visitWss = typeof visit?.wss === "number" ? visit.wss : null
    const wss = cachedWss ?? visitWss
    const safetyLevel = cached && cachedWss !== null
        ? getSafetyLevel(cachedWss)
        : visit?.safetyLevel ?? (wss !== null ? getSafetyLevel(wss) : null)
    const timestamp = toTimestamp(cached?.lastAnalyzed)
        ?? toTimestamp(visit?.timestamp)

    return (
        <SiteDetailsContext.Provider value={value}>
            {children}
            <SiteDetailsPanel
                open={open}
                onOpenChange={setOpen}
                domain={target?.domain ?? ""}
                timestamp={timestamp}
                wss={wss}
                safetyLevel={safetyLevel}
                siteData={cached ?? null}
                legacyDetails={visit?.details}
                highlightSection={target?.highlightSection}
            />
        </SiteDetailsContext.Provider>
    )
}

export function useSiteDetails(): SiteDetailsContextValue {
    const ctx = React.useContext(SiteDetailsContext)
    if (!ctx) {
        throw new Error("useSiteDetails must be used within a SiteDetailsProvider")
    }
    return ctx
}
