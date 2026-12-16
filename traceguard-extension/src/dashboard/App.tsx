import React, { Suspense, useEffect } from 'react'
import { HashRouter as Router, Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ThemeProvider, useTheme } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { WeeklyDigestToast } from "@/components/traceguard/weekly-digest-toast"
import Layout from "@/components/traceguard/layout"
import { useSettings } from "@/lib/useStorage"
import { AuthProvider } from "@/components/traceguard/auth-provider"
import { LoadingScreen } from "@/components/traceguard/loading-screen"
import { resilientLazy } from "@/lib/resilient-lazy"

// Import pages (lazy-loaded so heavy chart/table dependencies only ship when
// their route is actually opened). resilientLazy self-heals when a chunk goes
// stale after an extension update — without it, an open dashboard tab crashes
// with "Failed to fetch dynamically imported module".
const OverviewPage = resilientLazy(() => import("@/components/traceguard/pages/overview"))
const HelpPage = resilientLazy(() => import("@/components/traceguard/pages/help"))
const SitesPage = resilientLazy(() => import("@/components/traceguard/pages/sites"))
const ExposurePage = resilientLazy(() => import("@/components/traceguard/pages/exposure"))
const CompanyPage = resilientLazy(() => import("@/components/traceguard/pages/company"))
const PrivacyPolicyPage = resilientLazy(() => import("@/components/traceguard/pages/privacy-policy"))
import { SettingsProvider, useSettingsModal } from "@/components/traceguard/settings-context"
import { SettingsModal } from "@/components/traceguard/settings-modal"
import { SiteDetailsProvider } from "@/components/traceguard/site-details-context"

import { ErrorBoundary } from '@/components/ErrorBoundary'

// Page Wrapper
function PageWrapper({ children }: { children: React.ReactNode }) {
    return (
        <Layout>
            <ErrorBoundary>
                {children}
            </ErrorBoundary>
        </Layout>
    )
}

import { toast } from "@/components/ui/toast"
import { useTranslation } from "react-i18next"

// Deep-link: open the settings modal (e.g. from a notification) via ?openSettings=privacy.
// Must live inside <Router> because it uses useSearchParams().
function DeepLinkHandler() {
    const [searchParams, setSearchParams] = useSearchParams()
    const { setSettingsOpen, setActiveTab } = useSettingsModal()

    useEffect(() => {
        const requested = searchParams.get('openSettings')
        if (requested) {
            setActiveTab(requested || 'privacy')
            setSettingsOpen(true)
            const next = new URLSearchParams(searchParams)
            next.delete('openSettings')
            setSearchParams(next, { replace: true })
        }
    }, [searchParams, setSearchParams, setActiveTab, setSettingsOpen])

    return null
}

const SETTINGS_TABS = new Set(['appearance', 'privacy', 'notifications', 'domain-lists', 'data', 'about'])

// Old links used #/settings?tab=privacy when Settings was a route. Settings is
// a modal now, so send those links to the real dashboard route and open the
// requested tab instead of landing on an empty page.
function LegacySettingsRedirect() {
    const location = useLocation()
    const requested = new URLSearchParams(location.search).get('tab') ?? 'privacy'
    const tab = SETTINGS_TABS.has(requested) ? requested : 'privacy'
    return <Navigate to={`/overview?openSettings=${encodeURIComponent(tab)}`} replace />
}

function LegacyRankingsRedirect() {
    const location = useLocation()
    return <Navigate to={`/sites${location.search}`} replace />
}

function AppContent() {
    const { t } = useTranslation()

    useEffect(() => {
        const handleQuotaExceeded = () => {
            toast.add({
                type: "error",
                title: t("Storage Full"),
                description: t("Couldn't save data — local storage is full. Clear some logs or sites to continue."),
                priority: "high",
            })
        }
        window.addEventListener('QUOTA_EXCEEDED', handleQuotaExceeded)
        
        const messageListener = (msg: any) => {
            if (msg?.type === 'QUOTA_EXCEEDED') handleQuotaExceeded();
        };
        chrome.runtime.onMessage.addListener(messageListener);

        return () => {
            window.removeEventListener('QUOTA_EXCEEDED', handleQuotaExceeded)
            chrome.runtime.onMessage.removeListener(messageListener);
        }    }, [t])
    return (
        <>
            <Toaster />
            <Router>
                {/* Inside the router: the toast navigates to the digest page. */}
                <WeeklyDigestToast />
                <DeepLinkHandler />
                <SiteDetailsProvider>
                <Suspense fallback={<LoadingScreen />}>
                    <Routes>
                        {/* Default route - redirect to Overview */}
                        <Route path="/" element={<Navigate to="/overview" replace />} />

                        {/* Main Overview (Landing Page) */}
                        <Route path="/overview" element={<PageWrapper><OverviewPage /></PageWrapper>} />

                        {/* Legacy dashboard route - redirect to overview */}
                        <Route path="/dashboard" element={<Navigate to="/overview" replace />} />

                        {/* Analyzed sites directory and detector health */}
                        <Route path="/sites" element={<PageWrapper><SitesPage /></PageWrapper>} />
                        <Route path="/rankings" element={<LegacyRankingsRedirect />} />

                        {/* Footprint ledger */}
                        <Route path="/exposure" element={<PageWrapper><ExposurePage /></PageWrapper>} />
                        <Route path="/company/:organization" element={<PageWrapper><CompanyPage /></PageWrapper>} />

                        {/* Management Pages */}
                        <Route path="/help" element={<PageWrapper><HelpPage /></PageWrapper>} />
                        <Route path="/privacy-policy" element={<PageWrapper><PrivacyPolicyPage /></PageWrapper>} />

                        {/* Legacy settings links and unknown URLs never render a blank page. */}
                        <Route path="/settings" element={<LegacySettingsRedirect />} />
                        <Route path="*" element={<Navigate to="/overview" replace />} />
                    </Routes>
                </Suspense>
                </SiteDetailsProvider>
            </Router>
        </>
    )
}

/**
 * Applies the saved theme when settings load.
 *
 * The provider used to be keyed on the theme, which remounted the whole tree
 * and closed whatever dialog was open, including Settings. Syncing through
 * `setTheme` applies the saved theme on load without remounting.
 */
function ThemeSync({ theme }: { theme?: string }) {
    const { setTheme } = useTheme();

    useEffect(() => {
        if (theme) setTheme(theme);
    }, [theme, setTheme]);

    return null;
}

function App() {
    const settings = useSettings();

    return (
        <ThemeProvider
            attribute="class"
            defaultTheme={settings?.theme || "system"}
            enableSystem={true}
            disableTransitionOnChange
        >
            <ThemeSync theme={settings?.theme} />
            <AuthProvider>
                <SettingsProvider>
                    <AppContent />
                    <SettingsModal />
                </SettingsProvider>
            </AuthProvider>
        </ThemeProvider>
    )
}

export default App

