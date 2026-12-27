/**
 * =============================================================================
 * SETTINGS PAGE - User Preferences and Data Management
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This is the main settings page where users can customize TraceGuard's
 * behavior and manage their stored data.
 * 
 * SETTINGS TABS:
 * 
 * 1. APPEARANCE TAB
 *    - Theme: Light/Dark/System mode
 *    - Display Mode: Popup vs Side Panel
 * 
 * 2. PRIVACY TAB
 *    - Browsing analysis, personal-info detection, rating lookup, and local AI
 *    - Vault auto-lock
 * 
 * 3. NOTIFICATIONS TAB
 *    - Alert Level: Silent/Balanced/Aggressive notification modes
 *    - Safety Threshold: Which safety bands trigger an alert
 * 
 * 4. DATA TAB
 *    - Data Retention: How long to keep logs (preset windows)
 *    - Storage Usage: Visual display of storage used
 *    - Clear Actions: Delete activity logs, reset score
 *    - Reset to Defaults: Restore settings, keeping logs and site lists
 *    - Danger Zone: Delete all data
 * 
 * 5. ABOUT TAB
 *    - Version info and extension description
 * 
 * FEATURES:
 *    - Changes are tracked and require manual save
 *    - Discard unsaved changes reverts to the last saved values
 *    - Reset to defaults option
 *    - Storage usage monitoring
 *    - Danger zone with confirmation dialogs
 * =============================================================================
 */

"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useAppState, useSettings } from "@/lib/useStorage"
import { ExportDataDialog } from "./export-data-dialog"
import { ImportDataDialog } from "./import-data-dialog"
import { storage } from "@/lib/storage"
import { captureError, logEvent } from "@/lib/diagnostics"
import { markSettingSuggestionSeen, type SettingSuggestionId } from "@/lib/setting-suggestions"
import { clearCachedPolicyReports } from "@/lib/ai/policy-report-cache"
import { LoadingSpinner } from "@/components/ui/pending"
import { getErrorLog, clearErrorLog, type ErrorLogEntry } from "@/lib/error-log"
import { setDevMode } from "@/lib/diagnostics"
import { toast } from '@/components/ui/toast'
import { Bell, Database, Info, OctagonAlert, Palette, ShieldUser, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Progress } from "@/components/ui/progress"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useTheme } from "@/components/theme-provider"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { ModelRecommendation } from "./model-recommendation"
import { useSettingsModal } from "./settings-context"
import { getIndicatorTextColor } from "@/lib/theme-utils"
import { CURRENT_SCHEMA_VERSION } from "@/background/services/migrations"
import { isPolicyCapableModel } from "@/lib/ai/hardware"


// Validates a bare domain (e.g. example.com, sub.example.co.uk). Rejects
// whitespace, ports, paths, and other junk that would silently never match.
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(\.[a-z]{2,})+$/i;

function isValidDomain(value: string): boolean {
    return DOMAIN_PATTERN.test(value);
}

// Safety-band alert cutoffs. A site scoring below the chosen value triggers an
// alert: 20 = critical only, 40 = poor and critical, 60 = fair and worse,
// 80 = good and worse. The stored value is still a number, so a value from the
// old slider that is not one of these stays selectable as a custom option.
const THRESHOLD_OPTIONS = [20, 40, 60, 80]

// Preset retention windows in days. Legacy values from the old slider that are
// not listed here stay selectable as a custom option rather than being changed.
const RETENTION_OPTIONS = [7, 14, 30, 60, 90]


// Section heading for every settings tab, matching the card titles on the dashboard pages.
function SettingsSectionHeader({ title, description }: { title: string; description: string }) {
    return (
        <div>
            <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
    )
}

// Setting item component for consistent styling
function SettingItem({
    label,
    labelId,
    description,
    descriptionClassName,
    note,
    controlId,
    controlOnMobileTop = false,
    controlBeside = false,
    stacked = false,
    tone = "default",
    children
}: {
    label: string
    /** Optional id for the label, e.g. to name a labelled section. */
    labelId?: string
    description?: string
    descriptionClassName?: string
    /** Optional caveat shown under the description, e.g. when a setting is inert. */
    note?: string
    /** Optional id linking this label to its control via htmlFor */
    controlId?: string
    /** Keep compact controls such as switches beside their label on phones. */
    controlOnMobileTop?: boolean
    /** Keep a single select beside the text on wider screens, even with a long description. */
    controlBeside?: boolean
    /** Force wide or action controls below the description at every viewport width. */
    stacked?: boolean
    /** Destructive rows keep the shared row layout with the danger border. */
    tone?: "default" | "destructive"
    children: React.ReactNode
}) {
    const destructive = tone === "destructive"
    const shouldStack = !controlBeside && (stacked || (description?.length ?? 0) > 60 || (note?.length ?? 0) > 60)
    const labelNode = (
        <Label id={labelId} htmlFor={controlId} className={`text-base font-medium${destructive ? " text-destructive" : ""}`}>{label}</Label>
    )
    const detailsNode = (
        <>
            {description && (
                <p className={`${descriptionClassName ?? "text-sm"} text-muted-foreground break-words`}>{description}</p>
            )}
            {note && (
                <p className={`text-sm break-words ${getIndicatorTextColor('warning')}`}>{note}</p>
            )}
        </>
    )

    if (controlBeside) {
        return (
            <div className={`grid grid-cols-1 gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-6${destructive ? " border-destructive/50" : ""}`}>
                <div className="min-w-0 space-y-0.5">{labelNode}{detailsNode}</div>
                <div className="flex min-w-0 max-w-full [&>*]:max-w-full sm:justify-end">{children}</div>
            </div>
        )
    }

    if (controlOnMobileTop && !shouldStack) {
        return (
            <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 rounded-lg border bg-card p-4 sm:items-center sm:gap-x-6${destructive ? " border-destructive/50" : ""}`}>
                <div className="col-start-1 row-start-1 min-w-0">{labelNode}</div>
                <div className="col-start-1 row-start-2 min-w-0 space-y-0.5">{detailsNode}</div>
                <div className="col-start-2 row-span-2 row-start-1 self-center">{children}</div>
            </div>
        )
    }

    // Long descriptions and wide controls stack below their text at every width.
    // Only short rows with compact controls stay side by side.
    return (
        <div className={`rounded-lg border bg-card p-4${destructive ? " border-destructive/50" : ""} ${shouldStack ? "flex flex-col gap-3" : "flex flex-wrap items-center justify-between gap-x-6 gap-y-3"}`}>
            <div className={`min-w-0 space-y-0.5${shouldStack ? "" : " flex-1 basis-[280px]"}`}>
                {labelNode}
                {detailsNode}
            </div>
            <div className={`flex max-w-full [&>*]:max-w-full${shouldStack ? " w-full" : " w-full flex-shrink-0 sm:w-auto"}`}>
                {children}
            </div>
        </div>
    )
}

export function SettingsModal() {
    const { t, i18n } = useTranslation()
    const state = useAppState()
    const settings = useSettings()
    const { setTheme: applyTheme } = useTheme()
    const { isSettingsOpen, setSettingsOpen, restoreSettingsFocus, activeTab, setActiveTab } = useSettingsModal()

    const [hasChanges, setHasChanges] = useState(false)
    const [discardOpen, setDiscardOpen] = useState(false)
    const [storageInfo, setStorageInfo] = useState({ bytesInUse: 0, quota: 0 })
    const [manifestVersion, setManifestVersion] = useState("1.0.0")
    const [schemaVersion, setSchemaVersion] = useState(CURRENT_SCHEMA_VERSION)

    // Local state for settings
    const [themeLocal, setThemeLocal] = useState(settings?.theme || "system")
    const [notificationLevel, setNotificationLevel] = useState(settings?.notificationLevel || "balanced")
    const [logRetentionDays, setLogRetentionDays] = useState(settings?.logRetentionDays || 30)
    const [databaseRefreshDays, setDatabaseRefreshDays] = useState(settings?.databaseRefreshDays ?? 0)
    const [wssThreshold, setWssThreshold] = useState(settings?.wssThreshold || 60)
    const [enabled, setEnabled] = useState(settings?.enabled ?? true)
    const [enablePIIDetection, setEnablePIIDetection] = useState(settings?.enablePIIDetection ?? true)
    const [weeklyDigest, setWeeklyDigest] = useState(settings?.weeklyDigest ?? true)
    const [enableCloudTosdr, setEnableCloudTosdr] = useState(settings?.enableCloudTosdr ?? false)
    const [domainAgeLookup, setDomainAgeLookup] = useState(settings?.domainAgeLookup ?? false)
    const [enableLocalSummaries, setEnableLocalSummaries] = useState(settings?.enableLocalSummaries ?? false)
    const [localSummaryModel, setLocalSummaryModel] = useState(settings?.localSummaryModel ?? 'qwen3.5:0.8b')
    const [ollamaModels, setOllamaModels] = useState<string[]>([])
    const [ollamaModelsLoading, setOllamaModelsLoading] = useState(false)
    const [ollamaModelsError, setOllamaModelsError] = useState(false)
    const [enableLocalPolicyReports, setEnableLocalPolicyReports] = useState(settings?.enableLocalPolicyReports ?? false)
    const [displayMode, setDisplayMode] = useState(settings?.displayMode || "sidebar")
    // Legacy "Never" (0) behaved exactly like "On Browser Close" (-1): both
    // simply skip the idle timer, and session storage clears on browser close
    // either way. Normalize any stored 0 to -1 and drop the redundant option.
    const [autoLockTimeout, setAutoLockTimeout] = useState(
        settings?.autoLockTimeout === 0 ? -1 : (settings?.autoLockTimeout ?? -1)
    )
    const [whitelist, setWhitelist] = useState<string[]>(settings?.whitelist || [])
    const [blacklist, setBlacklist] = useState<string[]>(settings?.blacklist || [])
    const [errorLog, setErrorLog] = useState<ErrorLogEntry[]>([])
    const [devMode, setDevModeLocal] = useState(settings?.devMode === true)
    const [exportOpen, setExportOpen] = useState(false)
    const [importOpen, setImportOpen] = useState(false)
    // Stored lists at the last sync, used to merge external allow/block list
    // updates without overwriting edits made in this draft.
    const baseListsRef = useRef({ whitelist: settings?.whitelist || [], blacklist: settings?.blacklist || [] })

    const refreshOllamaModels = useCallback(async () => {
        setOllamaModelsLoading(true)
        setOllamaModelsError(false)
        try {
            const { listOllamaModels } = await import('@/lib/ai/ollama')
            setOllamaModels(await listOllamaModels())
        } catch (error) {
            setOllamaModelsError(true)
            logEvent('ui', 'warn', 'ai_summary_model_list_ui_failed', 'Settings could not refresh locally installed Ollama models', {
                error: error instanceof Error ? error.message : String(error),
            })
        } finally {
            setOllamaModelsLoading(false)
        }
    }, [])

    useEffect(() => {
        if (isSettingsOpen && (enableLocalSummaries || enableLocalPolicyReports)) {
            void refreshOllamaModels()
        }
    }, [isSettingsOpen, enableLocalSummaries, enableLocalPolicyReports, refreshOllamaModels])

    // Fetch manifest version
    useEffect(() => {
        const manifest = chrome.runtime.getManifest()
        setManifestVersion(manifest.version)
    }, [])

    // Fetch schema version from storage
    useEffect(() => {
        chrome.storage.local.get<{ schemaVersion?: number }>('schemaVersion').then((result) => {
            setSchemaVersion(result.schemaVersion || CURRENT_SCHEMA_VERSION)
        })
    }, [])

    // Fetch storage usage
    useEffect(() => {
        const updateStorageInfo = async () => {
            setStorageInfo(await storage.getStorageUsage())
        }

        updateStorageInfo()
        const interval = setInterval(updateStorageInfo, 5000)
        return () => clearInterval(interval)
    }, [])

    // Refresh the local-only error list whenever the modal opens, and follow new
    // errors while it stays open. The list is cleared when the browser starts.
    useEffect(() => {
        if (!isSettingsOpen) return
        getErrorLog().then(setErrorLog)
        const listener = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
            if (areaName === 'local' && changes.errorLog) {
                getErrorLog().then(setErrorLog)
            }
        }
        chrome.storage.onChanged.addListener(listener)
        return () => chrome.storage.onChanged.removeListener(listener)
    }, [isSettingsOpen])

    // Copies the stored settings into the form's local state. Used on load and
    // when the user discards unsaved edits, so both paths apply the same values.
    const syncLocalFromSettings = useCallback((s: NonNullable<typeof settings>) => {
        setThemeLocal(s.theme || "system")
        setNotificationLevel(s.notificationLevel || "balanced")
        setLogRetentionDays(s.logRetentionDays || 30)
        setDatabaseRefreshDays(s.databaseRefreshDays ?? 0)
        setWssThreshold(s.wssThreshold || 60)
        setEnabled(s.enabled ?? true)
        setEnablePIIDetection(s.enablePIIDetection ?? true)
        setWeeklyDigest(s.weeklyDigest ?? true)
        setEnableCloudTosdr(s.enableCloudTosdr ?? false)
        setDomainAgeLookup(s.domainAgeLookup ?? false)
        setEnableLocalSummaries(s.enableLocalSummaries ?? false)
        setLocalSummaryModel(s.localSummaryModel ?? 'qwen3.5:0.8b')
        setEnableLocalPolicyReports(s.enableLocalPolicyReports ?? false)
        setDisplayMode(s.displayMode || "sidebar")
        setAutoLockTimeout(s.autoLockTimeout === 0 ? -1 : (s.autoLockTimeout ?? -1))
        baseListsRef.current = { whitelist: s.whitelist || [], blacklist: s.blacklist || [] }
        setWhitelist(s.whitelist || [])
        setBlacklist(s.blacklist || [])
        setDevModeLocal(s.devMode === true)
        setDevMode(s.devMode === true)
    }, [])

    // Sync local state with stored settings when they load. While the user has
    // unsaved edits, an external update (for example a site added to the allow
    // list from the PII card) must not wipe the draft; saveSettings merges the
    // lists against the freshest stored values instead.
    useEffect(() => {
        if (settings && !hasChanges) syncLocalFromSettings(settings)
    }, [settings, hasChanges, syncLocalFromSettings])

    if (!state || !settings) return <div className="p-4"><LoadingSpinner label={t("Loading...")} /></div>

    const handleChange = () => {
        setHasChanges(true)
    }

    // Revert unsaved edits back to the last saved settings, without touching what
    // is stored. This backs the "Discard changes" button in the save bar;
    // restoring factory defaults is a separate action in the Data tab.
    const revertChanges = () => {
        if (settings) syncLocalFromSettings(settings)
        setHasChanges(false)
    }

    const saveSettings = async () => {
        const latest = await storage.getSettings()
        const whitelistEdited = JSON.stringify(whitelist) !== JSON.stringify(baseListsRef.current.whitelist)
        const blacklistEdited = JSON.stringify(blacklist) !== JSON.stringify(baseListsRef.current.blacklist)
        const updatedSettings = {
            ...latest,
            theme: themeLocal,
            notificationLevel,
            enabled,
            logRetentionDays,
            databaseRefreshDays: databaseRefreshDays as 0 | 1 | 3 | 7 | 14 | 30,
            wssThreshold,
            enablePIIDetection,
            weeklyDigest,
            enableCloudTosdr,
            domainAgeLookup,
            enableLocalSummaries,
            localSummaryModel,
            enableLocalPolicyReports,
            displayMode,
            autoLockTimeout,
            whitelist: whitelistEdited ? whitelist : latest.whitelist,
            blacklist: blacklistEdited ? blacklist : latest.blacklist,
            devMode,
        }

        await chrome.storage.local.set({ settings: updatedSettings })
        // Once a user turns an optional feature on, they know it exists. Never
        // suggest it later if they turn it off again.
        const markSeen = (id: SettingSuggestionId) => {
            void markSettingSuggestionSeen(id).catch(error => {
                captureError('storage', error, 'setting_suggestion_mark_failed')
            })
        }
        if (enableCloudTosdr) markSeen('liveRatingLookup')
        if (enableLocalPolicyReports) markSeen('localPolicyReports')
        // Turning the feature off, or choosing a different model, should not
        // leave reports generated under the previous configuration behind.
        const previousModel = latest.localSummaryModel ?? 'qwen3.5:0.8b'
        if ((latest.enableLocalPolicyReports && !enableLocalPolicyReports) || previousModel !== localSummaryModel) {
            void clearCachedPolicyReports()
        }
        if (latest.devMode === true && !devMode) {
            await clearErrorLog()
            setErrorLog([])
        }
        applyTheme(themeLocal)

        chrome.runtime.sendMessage({
            type: 'SETTINGS_CHANGED',
            settings: updatedSettings
        })

        setHasChanges(false)
        toast.add({
            type: 'success',
            title: t('Settings Saved'),
            description: t('Your preferences have been updated successfully.'),
        })
    }

    const resetSettings = async () => {
        const defaultPreferences = {
            theme: "system" as const,
            notificationLevel: "balanced" as const,
            enabled: true,
            notifications: true,
            logRetentionDays: 30,
            databaseRefreshDays: 7 as const,
            wssThreshold: 60,
            enablePIIDetection: true,
            weeklyDigest: true,
            enableCloudTosdr: false,
            domainAgeLookup: false,
            enableLocalSummaries: false,
            localSummaryModel: 'qwen3.5:0.8b',
            enableLocalPolicyReports: false,
            displayMode: "sidebar" as const,
            autoLockTimeout: -1,
            devMode: false,
        }

        // Apply defaults to local state
        setThemeLocal(defaultPreferences.theme)
        applyTheme(defaultPreferences.theme)
        setNotificationLevel(defaultPreferences.notificationLevel)
        setEnabled(defaultPreferences.enabled)
        setLogRetentionDays(defaultPreferences.logRetentionDays)
        setDatabaseRefreshDays(defaultPreferences.databaseRefreshDays)
        setWssThreshold(defaultPreferences.wssThreshold)
        setEnablePIIDetection(defaultPreferences.enablePIIDetection)
        setWeeklyDigest(defaultPreferences.weeklyDigest)
        setEnableCloudTosdr(defaultPreferences.enableCloudTosdr)
        setDomainAgeLookup(defaultPreferences.domainAgeLookup)
        setEnableLocalSummaries(defaultPreferences.enableLocalSummaries)
        setLocalSummaryModel(defaultPreferences.localSummaryModel)
        setEnableLocalPolicyReports(defaultPreferences.enableLocalPolicyReports)
        setDisplayMode(defaultPreferences.displayMode)
        setAutoLockTimeout(defaultPreferences.autoLockTimeout)
        setDevModeLocal(defaultPreferences.devMode)
        setDevMode(defaultPreferences.devMode)

        // Merge defaults with the freshest stored settings to preserve other
        // data (allow and block lists, notifications flag, etc.).
        const latest = await storage.getSettings()
        const newSettings = {
            ...latest,
            ...defaultPreferences
        }
        baseListsRef.current = { whitelist: newSettings.whitelist || [], blacklist: newSettings.blacklist || [] }

        await chrome.storage.local.set({ settings: newSettings })
        // Reset disables local policy reports and restores the default model,
        // so cached analyses must not outlive the previous configuration.
        const previousModel = latest.localSummaryModel ?? 'qwen3.5:0.8b'
        if (latest.enableLocalPolicyReports || previousModel !== defaultPreferences.localSummaryModel) {
            void clearCachedPolicyReports()
        }
        if (latest.devMode === true) {
            await clearErrorLog()
            setErrorLog([])
        }

        chrome.runtime.sendMessage({
            type: 'SETTINGS_CHANGED',
            settings: newSettings
        })

        setHasChanges(false)
        toast.add({
            type: 'info',
            title: t('Settings Reset'),
            description: t('Preferences restored to default values.'),
        })
    }

    const clearActivityLogs = async () => {
        // Canonical path: removes keys so encrypted fields are never replaced
        // by plaintext sentinels. The AlertDialog is the single confirmation.
        await storage.clearActivityLogs()
        toast.add({
            type: 'success',
            title: t('Activity Logs Cleared'),
            description: t('All logged events have been removed.'),
        })
    }

    const resetPrivacyScore = async () => {
        await storage.resetScore()
        toast.add({
            type: 'success',
            title: t('Privacy Score Reset'),
            description: t('Score history, site data, setup marks, and domain facts were cleared.'),
        })
    }

    const clearAllData = async () => {
        await storage.clearAll()
        toast.add({
            type: 'success',
            title: t('All Data Cleared'),
            description: t('Extension data has been reset. Reloading...'),
        })
        setTimeout(() => window.location.reload(), 2000)
    }


    const exportData = () => {
        setExportOpen(true)
    }

    const storagePercentage = storageInfo.quota > 0
        ? Math.min(100, (storageInfo.bytesInUse / storageInfo.quota) * 100)
        : 0

    return (
        <>
            <Dialog
                open={isSettingsOpen}
                onOpenChange={(open) => {
                    // Never close silently while there are unsaved changes -
                    // ask first (the confirm dialog below resolves the choice).
                    if (!open && hasChanges) {
                        setDiscardOpen(true)
                        return
                    }
                    setSettingsOpen(open)
                }}
            >
            <DialogContent
                // Height is capped to the viewport so a short window (a laptop with
                // devtools open, landscape phone) never clips the dialog's top and
                // bottom. The base 520px is the preferred height; max-h wins when the
                // viewport is shorter. Width keeps a small margin on narrow screens
                // instead of spanning edge to edge.
                className="max-w-4xl w-[calc(100vw-1rem)] sm:w-full h-[600px] max-h-[calc(100dvh-2rem)] p-0 overflow-hidden gap-0 bg-background border shadow-2xl flex flex-col"
                onCloseAutoFocus={(event) => {
                    const target = restoreSettingsFocus()
                    if (!target) return
                    event.preventDefault()
                    target.focus({ preventScroll: true })
                }}
                onEscapeKeyDown={(e) => {
                    if (hasChanges) {
                        e.preventDefault()
                        setDiscardOpen(true)
                    }
                }}
                onInteractOutside={(e) => {
                    if (hasChanges) {
                        e.preventDefault()
                        setDiscardOpen(true)
                    }
                }}
            >
                <DialogTitle className="sr-only">{t("Settings")}</DialogTitle>
                <DialogDescription className="sr-only">{t("Configure TraceGuard preferences")}</DialogDescription>

                <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-w-0 flex-1 min-h-0 w-full flex-col sm:flex-row">
                    {/* The compact section picker keeps mobile navigation legible;
                        desktop uses the same clear text labels. */}
                    <div className="flex w-full shrink-0 flex-col border-b bg-muted/10 sm:h-full sm:w-[240px] sm:border-b-0 sm:border-r">
                        <div className="p-4 py-4 sm:py-6">
                            <h2 className="text-xl font-bold tracking-tight">{t("Settings")}</h2>
                        </div>
                        <div className="px-4 pb-4 sm:hidden">
                            <Select value={activeTab} onValueChange={setActiveTab}>
                                <SelectTrigger aria-label={t("Settings section")} className="w-full bg-background">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="appearance">{t("Appearance")}</SelectItem>
                                    <SelectItem value="privacy">{t("Privacy")}</SelectItem>
                                    <SelectItem value="notifications">{t("Notifications")}</SelectItem>
                                    <SelectItem value="domain-lists">{t("Allowed and flagged")}</SelectItem>
                                    <SelectItem value="data">{t("Data")}</SelectItem>
                                    <SelectItem value="about">{t("About")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="hidden sm:block">
                            <TabsList className="flex h-auto w-full flex-col items-stretch justify-start gap-0 bg-transparent p-3 pt-0 sm:space-y-1">
                                <TabsTrigger value="appearance" aria-label={t("Appearance")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <Palette aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("Appearance")}</span>
                                </TabsTrigger>
                                <TabsTrigger value="privacy" aria-label={t("Privacy")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <ShieldUser aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("Privacy")}</span>
                                </TabsTrigger>
                                <TabsTrigger value="notifications" aria-label={t("Notifications")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <Bell aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("Notifications")}</span>
                                </TabsTrigger>
                                <TabsTrigger value="domain-lists" aria-label={t("Allowed and flagged")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <OctagonAlert aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("Allowed and flagged")}</span>
                                </TabsTrigger>
                                <TabsTrigger value="data" aria-label={t("Data")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <Database aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("Data")}</span>
                                </TabsTrigger>
                                <TabsTrigger value="about" aria-label={t("About")} className="w-full justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-muted">
                                    <Info aria-hidden="true" className="h-4 w-4" />
                                    <span>{t("About")}</span>
                                </TabsTrigger>
                            </TabsList>
                        </div>
                    </div>

                    {/* Content Area */}
                    <div className="flex min-w-0 flex-1 flex-col relative min-h-0 overflow-hidden">
                        {/* Save Changes Bar - At Top */}
                        {hasChanges && (
                            <div className="border-b border-primary/50 bg-background/95 backdrop-blur pl-4 pr-12 py-3 z-10 shrink-0 sm:pl-6 sm:pr-14">
                                <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex items-center gap-2 text-sm">
                                        <div className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                                        <span className="text-muted-foreground">{t("You have unsaved changes")}</span>
                                    </div>
                                    <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                                        <Button variant="ghost" size="sm" onClick={revertChanges}>
                                            {t("Discard changes")}
                                        </Button>
                                        <Button size="sm" onClick={saveSettings}>
                                            {t("Save Changes")}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="min-w-0 flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 scroll-smooth space-y-6 sm:p-6">

                {/* Appearance Tab */}
                <TabsContent value="appearance" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("Appearance")}
                        description={t("Customize how TraceGuard looks and opens")}
                    />
                    <Separator />
                    <div className="space-y-4">
                        <SettingItem
                            label={t("Theme")}
                            description={t("Choose between light, dark, or system theme")}
                            controlBeside
                        >
                            <Select
                                value={themeLocal}
                                onValueChange={(value) => {
                                    setThemeLocal(value as 'light' | 'dark' | 'system')
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="system">{t("System")}</SelectItem>
                                    <SelectItem value="light">{t("Light")}</SelectItem>
                                    <SelectItem value="dark">{t("Dark")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                        <SettingItem
                            label={t("Display Mode")}
                            description={t("How TraceGuard opens when you click the extension icon")}
                            controlBeside
                        >
                            <Select
                                value={displayMode}
                                onValueChange={(value) => {
                                    setDisplayMode(value as 'popup' | 'sidebar')
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="popup">{t("Popup")}</SelectItem>
                                    <SelectItem value="sidebar">{t("Side Panel")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>
                    </div>
                </TabsContent>

                {/* Privacy Tab */}
                <TabsContent value="privacy" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("Privacy")}
                        description={t("Configure analysis, local AI, and rating lookups")}
                    />
                    <Separator />
                    <div className="space-y-4">
                        <SettingItem
                            label={t("Extension Enabled")}
                            description={t("Pause site analysis, personal-info checks, and recording")}
                            controlId="enabled-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="enabled-toggle"
                                checked={enabled}
                                onCheckedChange={(checked) => {
                                    setEnabled(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>

                        <SettingItem
                            label={t("Personal Information Detection")}
                            description={t("Detect when you enter personal information on websites")}
                            controlId="pii-detection-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="pii-detection-toggle"
                                checked={enablePIIDetection}
                                onCheckedChange={(checked) => {
                                    setEnablePIIDetection(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>

                        <SettingItem
                            label={t("Live Rating Lookup")}
                            description={t("Check ToS;DR when a local rating is missing or stale. Sends the site domain.")}
                            controlId="cloud-tosdr-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="cloud-tosdr-toggle"
                                checked={enableCloudTosdr}
                                onCheckedChange={(checked) => {
                                    setEnableCloudTosdr(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>

                        <SettingItem
                            label={t("Look up domain age when I visit a site")}
                            description={t("Read registration date and registrar from RDAP. Sends the site domain.")}
                            note={t("The registry sees your IP address. Owner details are usually redacted.")}
                            controlId="domain-age-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="domain-age-toggle"
                                checked={domainAgeLookup}
                                onCheckedChange={(checked) => {
                                    setDomainAgeLookup(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>

                        <SettingItem
                            label={t("Local AI Summaries")}
                            description={t("Optional Ollama summaries on this device. Sends domains, scores, and counts.")}
                            note={t("Overview summaries add up to five domains. No page text or field names.")}
                            controlId="local-summary-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="local-summary-toggle"
                                checked={enableLocalSummaries}
                                onCheckedChange={async (checked) => {
                                    setEnableLocalSummaries(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>
                        <SettingItem
                            label={t("Local Policy Reports")}
                            description={t("Checks unrated policies with local Ollama. Reports never change scores.")}
                            note={t("Fetches pages directly; a fallback tab may use your session.")}
                            controlId="local-policy-report-toggle"
                            controlOnMobileTop
                        >
                            <Switch
                                id="local-policy-report-toggle"
                                checked={enableLocalPolicyReports}
                                onCheckedChange={(checked) => {
                                    setEnableLocalPolicyReports(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>
                        {(enableLocalSummaries || enableLocalPolicyReports) && (
                            <ModelRecommendation installedModels={ollamaModels} />
                        )}
                        {enableLocalPolicyReports && !isPolicyCapableModel(localSummaryModel) && (
                            <p role="status" className="text-sm text-warning">
                                {t("Policy reports need a listed 9B+ model such as qwen3.5:9b.")}
                            </p>
                        )}
                        {(enableLocalSummaries || enableLocalPolicyReports) && (
                            <SettingItem
                                label={t("Ollama Model")}
                                description={t("Choose an installed model. Saved choices stay visible when unavailable.")}
                                controlId="local-summary-model"
                                stacked
                                note={ollamaModelsError
                                    ? t("Could not load Ollama models. Check that Ollama runs and allows this origin.")
                                    : !ollamaModelsLoading && ollamaModels.length === 0
                                        ? t("No installed Ollama models found.")
                                        : undefined}
                            >
                                <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row">
                                    <Select
                                        value={localSummaryModel}
                                        onValueChange={(value) => {
                                            setLocalSummaryModel(value)
                                            handleChange()
                                        }}
                                        disabled={ollamaModelsLoading || ollamaModels.length === 0}
                                    >
                                        <SelectTrigger id="local-summary-model" className="w-full min-w-0 sm:flex-1 sm:w-auto">
                                            <SelectValue placeholder={ollamaModelsLoading ? t("Loading Ollama models…") : t("No installed Ollama models found.")} />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {localSummaryModel && !ollamaModelsError && !ollamaModels.includes(localSummaryModel) && (
                                                <SelectItem value={localSummaryModel}>{localSummaryModel} ({t("not installed")})</SelectItem>
                                            )}
                                            {ollamaModels.map((model) => <SelectItem key={model} value={model}>{model}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="w-full shrink-0 sm:w-auto"
                                        onClick={() => void refreshOllamaModels()}
                                        disabled={ollamaModelsLoading}
                                    >
                                        {ollamaModelsLoading ? t("Refreshing…") : t("Refresh")}
                                    </Button>
                                </div>
                            </SettingItem>
                        )}

                        <SettingItem
                            label={t("Vault Auto-Lock")}
                            description={t("Lock the vault after the selected period without activity")}
                            controlBeside
                        >
                            <Select
                                value={autoLockTimeout.toString()}
                                onValueChange={(value) => {
                                    setAutoLockTimeout(Number(value))
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="-1">{t("On Browser Close")}</SelectItem>
                                    <SelectItem value="1">{t("After 1 Minute")}</SelectItem>
                                    <SelectItem value="5">{t("After 5 Minutes")}</SelectItem>
                                    <SelectItem value="15">{t("After 15 Minutes")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                    </div>
                </TabsContent>

                {/* Notifications Tab */}
                <TabsContent value="notifications" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("Notifications")}
                        description={t("Choose which alerts TraceGuard sends and how often")}
                    />
                    <Separator />
                    <div className="space-y-4">
                        <SettingItem
                            label={t("Alert Level")}
                            description={
                                notificationLevel === "silent"
                                    ? t("No system alerts. Items remain in the alert history.")
                                    : notificationLevel === "balanced"
                                        ? t("Critical and warning alerts. Up to five system alerts per session.")
                                        : t("All alert levels. Up to five system alerts per session.")
                            }
                            controlBeside
                        >
                            <Select
                                value={notificationLevel}
                                onValueChange={(value) => {
                                    setNotificationLevel(value as 'silent' | 'balanced' | 'aggressive')
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="silent">{t("Silent")}</SelectItem>
                                    <SelectItem value="balanced">{t("Balanced")}</SelectItem>
                                    <SelectItem value="aggressive">{t("Aggressive")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                        <SettingItem
                            label={t("Safety Threshold")}
                            description={t("Warn below this safety score. Scores of 20 or lower stay critical.")}
                            controlBeside
                        >
                            <Select
                                value={String(wssThreshold)}
                                onValueChange={(value) => {
                                    setWssThreshold(Number(value))
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[220px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {!THRESHOLD_OPTIONS.includes(wssThreshold) && (
                                        <SelectItem value={String(wssThreshold)}>{t("Custom")} ({wssThreshold})</SelectItem>
                                    )}
                                    <SelectItem value="20">{t("No threshold-based warnings (critical at 20 or lower)")}</SelectItem>
                                    <SelectItem value="40">{t("Poor or worse (below 40)")}</SelectItem>
                                    <SelectItem value="60">{t("Fair or worse (below 60)")}</SelectItem>
                                    <SelectItem value="80">{t("Good or worse (below 80)")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                        <SettingItem
                            label={t("Weekly digest")}
                            description={t("Weekly summary of handovers, low scores, and trackers.")}
                            controlId="weekly-digest"
                            controlOnMobileTop
                        >
                            <Switch
                                id="weekly-digest"
                                checked={weeklyDigest}
                                onCheckedChange={(checked) => {
                                    setWeeklyDigest(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>
                    </div>
                </TabsContent>

                {/* Domain Lists Tab */}
                <TabsContent value="domain-lists" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("Allowed and flagged sites")}
                        description={t("Allowed sites are trusted for safety only. A weak data grade still costs.")}
                    />
                    <Separator />
                    
                    <div className="space-y-6">
                        <div className="space-y-4">
                            <h4 className="text-base font-medium">{t("Allowed sites")}</h4>
                            <p className="text-sm text-muted-foreground">{t("Trusted for safety only. Personal info skips safety penalties and alerts.")}</p>
                            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                                <Input 
                                    id="add-whitelist" 
                                    placeholder={t("e.g. example.com")} 
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            const val = e.currentTarget.value.trim().toLowerCase();
                                            if (val && !isValidDomain(val)) {
                                                toast.add({ type: "error", title: t("Invalid domain"), description: t("Please enter a valid domain (e.g., example.com)"), priority: "high" });
                                            } else if (val && !whitelist.includes(val)) {
                                                setWhitelist([...whitelist, val]);
                                                handleChange();
                                            }
                                            e.currentTarget.value = '';
                                        }
                                    }}
                                />
                                <Button variant="outline" onClick={() => {
                                    const input = document.getElementById('add-whitelist') as HTMLInputElement;
                                    const val = input.value.trim().toLowerCase();
                                    if (val && !isValidDomain(val)) {
                                        toast.add({ type: "error", title: t("Invalid domain"), description: t("Please enter a valid domain (e.g., example.com)"), priority: "high" });
                                    } else if (val && !whitelist.includes(val)) {
                                        setWhitelist([...whitelist, val]);
                                        handleChange();
                                    }
                                    input.value = '';
                                }}>{t("Add")}</Button>
                            </div>
                            <div className="rounded-md border max-h-40 overflow-y-auto">
                                {whitelist.length === 0 ? (
                                    <div className="p-4 text-center text-sm text-muted-foreground">{t("No allowed sites")}</div>
                                ) : (
                                    <ul className="divide-y">
                                        {whitelist.map(domain => (
                                            <li key={domain} className="flex items-center justify-between gap-2 p-2 px-3 text-sm">
                                                <span className="min-w-0 break-words">{domain}</span>
                                                <Button variant="ghost" size="icon" aria-label={`${t("Delete")}: ${domain}`} title={`${t("Delete")}: ${domain}`} className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => {
                                                    setWhitelist(whitelist.filter(d => d !== domain));
                                                    handleChange();
                                                }}>
                                                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </div>

                        <Separator />

                        <div className="space-y-4">
                            <h4 className="text-base font-medium">{t("Flagged sites")}</h4>
                            <p className="text-sm text-muted-foreground">{t("Marks the site critical and high risk.")}</p>
                            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                                <Input 
                                    id="add-blacklist" 
                                    placeholder={t("e.g. badsite.com")} 
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            const val = e.currentTarget.value.trim().toLowerCase();
                                            if (val && !isValidDomain(val)) {
                                                toast.add({ type: "error", title: t("Invalid domain"), description: t("Please enter a valid domain (e.g., example.com)"), priority: "high" });
                                            } else if (val && !blacklist.includes(val)) {
                                                setBlacklist([...blacklist, val]);
                                                handleChange();
                                            }
                                            e.currentTarget.value = '';
                                        }
                                    }}
                                />
                                <Button variant="outline" onClick={() => {
                                    const input = document.getElementById('add-blacklist') as HTMLInputElement;
                                    const val = input.value.trim().toLowerCase();
                                    if (val && !isValidDomain(val)) {
                                        toast.add({ type: "error", title: t("Invalid domain"), description: t("Please enter a valid domain (e.g., example.com)"), priority: "high" });
                                    } else if (val && !blacklist.includes(val)) {
                                        setBlacklist([...blacklist, val]);
                                        handleChange();
                                    }
                                    input.value = '';
                                }}>{t("Add")}</Button>
                            </div>
                            <div className="rounded-md border max-h-40 overflow-y-auto">
                                {blacklist.length === 0 ? (
                                    <div className="p-4 text-center text-sm text-muted-foreground">{t("No flagged sites")}</div>
                                ) : (
                                    <ul className="divide-y">
                                        {blacklist.map(domain => (
                                            <li key={domain} className="flex items-center justify-between gap-2 p-2 px-3 text-sm">
                                                <span className="min-w-0 break-words">{domain}</span>
                                                <Button variant="ghost" size="icon" aria-label={`${t("Delete")}: ${domain}`} title={`${t("Delete")}: ${domain}`} className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => {
                                                    setBlacklist(blacklist.filter(d => d !== domain));
                                                    handleChange();
                                                }}>
                                                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </div>
                    </div>
                </TabsContent>

                {/* Data Tab */}
                <TabsContent value="data" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("Data")}
                        description={t("Manage your data storage, exports, and deletions")}
                    />
                    <Separator />
                    
                    <div className="space-y-4">
                        <SettingItem
                            label={t("Data Retention")}
                            description={t("Delete old activity logs after this period.")}
                            controlBeside
                        >
                            <Select
                                value={String(logRetentionDays)}
                                onValueChange={(value) => {
                                    setLogRetentionDays(Number(value))
                                    handleChange()
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {!RETENTION_OPTIONS.includes(logRetentionDays) && (
                                        <SelectItem value={String(logRetentionDays)}>{t("Custom")} ({logRetentionDays})</SelectItem>
                                    )}
                                    <SelectItem value="7">{t("7 days")}</SelectItem>
                                    <SelectItem value="14">{t("14 days")}</SelectItem>
                                    <SelectItem value="30">{t("30 days")}</SelectItem>
                                    <SelectItem value="60">{t("60 days")}</SelectItem>
                                    <SelectItem value="90">{t("90 days")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                        <SettingItem
                            label={t("Ratings Refresh")}
                            description={t("Refresh the ratings catalog on this schedule. Sends no visited sites.")}
                            controlBeside
                            note={databaseRefreshDays === 0 ? t("Off: ratings update only when the extension updates.") : undefined}
                        >
                            <Select value={String(databaseRefreshDays)} onValueChange={(value) => {
                                setDatabaseRefreshDays(Number(value) as 0 | 1 | 3 | 7 | 14 | 30)
                                handleChange()
                            }}>
                                <SelectTrigger className="w-full sm:w-auto sm:min-w-[180px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="0">{t("Off")}</SelectItem>
                                    <SelectItem value="1">{t("1 day")}</SelectItem>
                                    <SelectItem value="3">{t("3 days")}</SelectItem>
                                    <SelectItem value="7">{t("7 days")}</SelectItem>
                                    <SelectItem value="14">{t("14 days")}</SelectItem>
                                    <SelectItem value="30">{t("30 days")}</SelectItem>
                                </SelectContent>
                            </Select>
                        </SettingItem>

                        <p className="text-sm text-muted-foreground break-words">
                            {t("Threat lists update automatically. This schedule applies only to ratings.")}
                        </p>

                        {/* Storage Usage */}
                        <SettingItem
                            label={t("Storage Used")}
                            description={`${(storageInfo.bytesInUse / 1024 / 1024).toFixed(2)} ${t("MB")}${storageInfo.quota > 0 ? ` ${t("of")} ${(storageInfo.quota / 1024 / 1024).toFixed(0)} ${t("MB")}` : ""}`}
                            stacked={storageInfo.quota > 0}
                        >
                            {storageInfo.quota > 0 && <Progress value={storagePercentage} className="h-2 w-full min-w-[180px]" />}
                        </SettingItem>
                                                <SettingItem
                            label={t("Export Data")}
                            description={t("Save a JSON backup, with optional password encryption")}
                            stacked
                        >
                            <div className="flex flex-wrap gap-2">
                                <Button variant="outline" onClick={() => setImportOpen(true)}>
                                    {t("Import")}
                                </Button>
                                <Button variant="outline" onClick={exportData}>
                                    {t("Export to JSON")}
                                </Button>
                            </div>
                        </SettingItem>

                        <SettingItem
                            label={t("Clear Data")}
                            description={t("Clear logs, or reset score, site data, setup marks, and domain facts.")}
                            stacked
                        >
                            <div className="flex flex-wrap gap-2">
                                <AlertDialog>
                                     <AlertDialogTrigger asChild>
                                        <Button variant="outline">
                                            {t("Clear Activity Logs")}
                                        </Button>
                                     </AlertDialogTrigger>
                                     <AlertDialogContent>
                                         <AlertDialogHeader>
                                             <AlertDialogTitle>{t("Clear Activity Logs?")}</AlertDialogTitle>
                                             <AlertDialogDescription>
                                                 {t("Deletes all activity logs. Your privacy score and saved site summaries stay.")}
                                             </AlertDialogDescription>
                                         </AlertDialogHeader>
                                         <AlertDialogFooter>
                                             <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                                             <AlertDialogAction onClick={clearActivityLogs}>{t("Continue")}</AlertDialogAction>
                                         </AlertDialogFooter>
                                     </AlertDialogContent>
                                 </AlertDialog>
                                 <AlertDialog>
                                     <AlertDialogTrigger asChild>
                                        <Button variant="outline">
                                            {t("Reset Privacy Score")}
                                        </Button>
                                     </AlertDialogTrigger>
                                     <AlertDialogContent>
                                         <AlertDialogHeader>
                                             <AlertDialogTitle>{t("Reset Privacy Score?")}</AlertDialogTitle>
                                             <AlertDialogDescription>
                                                 {t("Clears score history, site data, handovers, setup marks, and domain facts.")}{" "}
                                                 {t("Logs stay.")}
                                             </AlertDialogDescription>
                                         </AlertDialogHeader>
                                         <AlertDialogFooter>
                                             <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                                             <AlertDialogAction onClick={resetPrivacyScore}>{t("Continue")}</AlertDialogAction>
                                         </AlertDialogFooter>
                                     </AlertDialogContent>
                                 </AlertDialog>
                            </div>
                        </SettingItem>

                        <SettingItem
                            label={t("Reset to Defaults")}
                            description={t("Restore defaults. Logs and site lists stay unchanged.")}
                            stacked
                        >
                            <div className="flex flex-wrap gap-2">
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="outline">
                                            {t("Reset to Defaults")}
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>{t("Reset settings to defaults?")}</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                                                                 {t("Restores settings to defaults. Logs and site lists stay.")}
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                                            <AlertDialogAction onClick={resetSettings}>{t("Continue")}</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        </SettingItem>

                        <SettingItem
                            label={t("Danger Zone")}
                            description={t("Delete all TraceGuard data from this browser.")}
                            stacked
                            tone="destructive"
                        >
                            <div className="flex flex-wrap gap-2">
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button variant="destructive">
                                            {t("Delete All Data")}
                                        </Button>
                                     </AlertDialogTrigger>
                                     <AlertDialogContent>
                                         <AlertDialogHeader>
                                             <AlertDialogTitle>{t("Are you absolutely sure?")}</AlertDialogTitle>
                                             <AlertDialogDescription>
                                                 {t("Deletes all TraceGuard data in this browser. Cannot be undone.")}
                                             </AlertDialogDescription>
                                         </AlertDialogHeader>
                                         <AlertDialogFooter>
                                             <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                                             <AlertDialogAction onClick={clearAllData} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t("Delete Data")}</AlertDialogAction>
                                         </AlertDialogFooter>
                                     </AlertDialogContent>
                                                                 </AlertDialog>
                            </div>
                        </SettingItem>
                    </div>
                </TabsContent>

                {/* About Tab */}
                <TabsContent value="about" className="min-w-0 w-full space-y-6 mt-0">
                    <SettingsSectionHeader
                        title={t("About TraceGuard")}
                        description={t("Version details and local diagnostics")}
                    />
                    <Separator />
                    <div className="rounded-lg border bg-card p-4 space-y-4">
                        <div className="grid min-w-0 grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                            <div>
                                <p className="text-xs text-muted-foreground">{t("Version")}</p>
                                <p className="font-medium tabular-nums">{manifestVersion}</p>
                            </div>
                            <div>
                                <p className="text-xs text-muted-foreground">{t("Schema")}</p>
                                <p className="font-medium tabular-nums">v{schemaVersion}</p>
                            </div>
                        </div>
                        <Separator />
                        <div className="space-y-3 text-sm text-muted-foreground">
                            <p>{t("TraceGuard stores analysis, personal-info events, and scores on this device.")}</p>
                            <ul className="list-disc space-y-1 pl-5">
                                <li>{t("Local AI summaries send site and score details to Ollama locally.")}</li>
                                <li>{t("Live Rating Lookup sends a domain to ToS;DR for missing or stale ratings.")}</li>
                                <li>{t("Domain Age Lookup sends a domain to its public RDAP registry while the setting is on.")}</li>
                                <li>{t("Local Policy Reports fetches up to four policy pages.")}</li>
                                <li>{t("Policy text and page address go only to Ollama locally.")}</li>
                                <li>{t("Policy hosts see request metadata, including your IP address.")}</li>
                                <li>{t("A fallback tab may use your session, send cookies, and enter history.")}</li>
                                <li>{t("Scheduled feeds download public data and never include sites you visit.")}</li>
                            </ul>
                        </div>
                    </div>

                    <section aria-labelledby="diagnostics-heading" className="space-y-4">
                        <SettingItem
                            label={t("Diagnostics")}
                            labelId="diagnostics-heading"
                            description={t("Record local errors. Never sent, and clears on restart.")}
                            controlId="dev-mode"
                            controlOnMobileTop
                        >
                            <Switch
                                id="dev-mode"
                                aria-label={t("Diagnostics")}
                                checked={devMode}
                                onCheckedChange={(checked) => {
                                    // Apply immediately so the list starts filling
                                    // right away; persisted with the other settings.
                                    // Stored errors are cleared only when the change
                                    // is saved, so Discard leaves diagnostics intact.
                                    setDevModeLocal(checked)
                                    setDevMode(checked)
                                    handleChange()
                                }}
                            />
                        </SettingItem>
                        {devMode && (
                            <div className="space-y-3 rounded-lg border bg-card p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-sm font-medium">{t("Recorded errors")}</p>
                                    <Badge variant="secondary" className="shrink-0 tabular-nums">
                                        {errorLog.length === 1 ? t("1 error") : t("{{count}} errors", { count: errorLog.length })}
                                    </Badge>
                                </div>
                                {errorLog.length === 0 ? (
                                    <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">{t("No errors recorded.")}</p>
                                ) : (
                                    <div role="region" aria-label={t("Recorded errors")} className="max-h-64 divide-y overflow-y-auto rounded-md border">
                                        {[...errorLog].reverse().map((entry, i) => (
                                            <div key={i} className="space-y-1 p-3 text-xs">
                                                <time dateTime={new Date(entry.timestamp).toISOString()} className="text-muted-foreground">{new Date(entry.timestamp).toLocaleString(i18n.language)}</time>
                                                <p className="break-all font-medium">{entry.message}</p>
                                                {entry.context && <p className="break-all text-muted-foreground">{entry.context}</p>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                </TabsContent>
                        </div>
                    </div>
                </Tabs>
            </DialogContent>
            </Dialog>

            <ExportDataDialog open={exportOpen} onOpenChange={setExportOpen} />
            <ImportDataDialog open={importOpen} onOpenChange={setImportOpen} />

            {/* Discard-unsaved-changes confirmation */}
            <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("Discard unsaved changes?")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("Your unsaved settings changes will be lost if you close.")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("Keep editing")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                // Restore the stored values as well as closing:
                                // the component stays mounted, so leaving the
                                // draft in place would show discarded edits the
                                // next time the modal opens.
                                setDiscardOpen(false)
                                revertChanges()
                                setSettingsOpen(false)
                            }}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            {t("Discard changes")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
