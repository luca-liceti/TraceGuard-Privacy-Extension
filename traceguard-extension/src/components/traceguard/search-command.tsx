"use client"

import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  Globe,
  Search,
  Palette,
  ShieldUser,
  Bell,
  HardDrive,
  Info,
  LayoutGrid,
  Footprints,
  MonitorSmartphone,
  Lock,
  AlertTriangle,
  Database,
  Download,
  Trash2,
  RotateCcw,
  RefreshCw,
  BarChart2,
  HelpCircle,
  Power,
} from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "@/components/ui/toast"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { useSiteCache } from "@/lib/useStorage"
import { storage } from "@/lib/storage"
import { ExportDataDialog } from "./export-data-dialog"
import { useSettingsModal } from "./settings-context"
import { SiteDetailsPanel } from "./site-details-panel"
import { SafetyBadge } from "./safety-badge"
import { getSafetyLevel } from "@/lib/risk-utils"
import { SiteRiskData } from "@/lib/types"
import { useAuth } from "@/components/traceguard/auth-provider"
import { useIsMobile } from "@/hooks/use-mobile"


/** A destructive quick action the user must confirm before it runs. */
interface ConfirmAction {
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => Promise<void> | void
}

export function SearchCommand() {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const [siteSearch, setSiteSearch] = React.useState("")
  const { sites } = useSiteCache()
  const { setSettingsOpen, setActiveTab } = useSettingsModal()
  const navigate = useNavigate()
  const { lock } = useAuth()
  const isMobile = useIsMobile()

  // State for Site Details Panel
  const [selectedSiteData, setSelectedSiteData] = React.useState<SiteRiskData | null>(null)
  const [selectedDomain, setSelectedDomain] = React.useState<string>("")
  const [isSitePanelOpen, setIsSitePanelOpen] = React.useState(false)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [pendingConfirm, setPendingConfirm] = React.useState<ConfirmAction | null>(null)

  // ⌘K shortcut
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((open) => !open)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  // ── Helpers ────────────────────────────────────────────────────────────────

  const goTo = (path: string) => {
    setOpen(false)
    setTimeout(() => {
      navigate(path)
    }, 50)
  }

  const openSettings = (tab: string) => {
    setOpen(false)
    setTimeout(() => {
      setActiveTab(tab)
      setSettingsOpen(true)
    }, 50)
  }

  const openSiteDetails = (domain: string, data: SiteRiskData) => {
    setOpen(false)
    setTimeout(() => {
      setSelectedDomain(domain)
      setSelectedSiteData(data)
      setIsSitePanelOpen(true)
    }, 50)
  }

  // ── Quick Actions ──────────────────────────────────────────────────────────

  // Destructive actions close the palette and raise a themed confirmation
  // dialog. The native `confirm()` blocked the whole page, ignored the theme and
  // translations, and could not be dismissed with the keyboard the way the rest
  // of the app's dialogs can.
  const requestConfirmation = (action: ConfirmAction) => {
    setOpen(false)
    setTimeout(() => setPendingConfirm(action), 50)
  }

  const handleLockExtension = () => {
    requestConfirmation({
      title: t("Lock TraceGuard?"),
      description: t("You will need to re-enter your Master Password to continue."),
      confirmLabel: t("Lock Extension"),
      onConfirm: () => {
        lock()
      },
    })
  }

  const handleExportData = () => {
    setOpen(false)
    setTimeout(() => {
      setExportOpen(true)
    }, 50)
  }

  const handleClearLogs = () => {
    requestConfirmation({
      title: t("Clear all activity logs?"),
      description: t("This cannot be undone."),
      confirmLabel: t("Clear Activity Logs"),
      onConfirm: async () => {
        await storage.clearActivityLogs()
        toast.add({
          type: "success",
          title: t("Activity Logs Cleared"),
          description: t("All logged events have been removed."),
        })
      },
    })
  }

  const handleResetScore = () => {
    requestConfirmation({
      title: t("Reset your Privacy Score to 100?"),
      description: t("This resets your Privacy Score to 100 and deletes score history, footprint records, recorded personal-info entries, site analysis cache, and unsaved session data. Activity logs stay."),
      confirmLabel: t("Reset Privacy Score"),
      onConfirm: async () => {
        await storage.resetScore()
        toast.add({
          type: "success",
          title: t("Privacy Score Reset"),
          description: t("Your UPS has been reset to 100."),
        })
      },
    })
  }

  // ── Data processing ────────────────────────────────────────────────────────

  // Top 3 most recently analyzed sites for the Most Recent Sites section.
  const recentSites = React.useMemo(() => {
    if (!sites || sites.length === 0) return []
    return [...sites]
      .sort(([, a], [, b]) => (Number(b.lastAnalyzed) || 0) - (Number(a.lastAnalyzed) || 0))
      .slice(0, 3)
  }, [sites])

  // Browse the ten highest-visit sites, while keeping every cached site
  // available when the user searches. Omit recent sites to avoid duplicate
  // cmdk values across the two groups.
  const visibleSites = React.useMemo(() => {
    if (!sites) return []
    const recentDomains = new Set(recentSites.map(([domain]) => String(domain)))
    return [...sites]
      .filter(([domain]) => !recentDomains.has(String(domain)))
      .sort(([, a], [, b]) =>
        (Number(b.visitCount) || 0) - (Number(a.visitCount) || 0)
        || (Number(b.lastAnalyzed) || 0) - (Number(a.lastAnalyzed) || 0)
      )
  }, [sites, recentSites])

  // ── Render helpers ─────────────────────────────────────────────────────────

  const SiteItem = ({ domain, data }: { domain: string; data: SiteRiskData }) => {
    const wss = data.wss || 0
    return (
      <CommandItem
        key={String(domain)}
        value={String(domain)}
        onSelect={() => openSiteDetails(domain, data)}
        className="flex items-center justify-between group"
      >
        <div className="flex items-center flex-1 min-w-0 mr-4">
          <Globe className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{domain}</span>
        </div>
        <SafetyBadge score={wss} className="shrink-0" />
      </CommandItem>
    )
  }

  // ── JSX ────────────────────────────────────────────────────────────────────

  return (
    <>
      {/* Trigger button: compact icon-only on mobile, full search field on wider screens. */}
      <Button
        variant="outline"
        size={isMobile ? "icon" : "default"}
        title={t("Search data or settings...")}
        aria-label={t("Search data or settings...")}
        className={isMobile
          ? "h-8 w-8 shrink-0 justify-center bg-background px-0 text-muted-foreground shadow-none"
          : "relative h-8 w-44 justify-start bg-background text-sm font-normal text-muted-foreground shadow-none sm:pr-12 md:w-40 lg:w-64"}
        onClick={() => setOpen(true)}
      >
        {isMobile ? (
          <Search className="size-4" aria-hidden="true" />
        ) : (
          <>
            <span className="hidden lg:inline-flex">{t("Search data or settings...")}</span>
            <span className="inline-flex lg:hidden">{t("Search...")}</span>
            <kbd className="pointer-events-none absolute right-[0.3rem] top-[0.3rem] hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[11px] font-medium opacity-100 sm:flex">
              <span className="text-xs">⌘</span>K
            </kbd>
          </>
        )}
      </Button>

      <CommandDialog
        open={open}
        title={t("Search data or settings...")}
        description={t("Type a command or search...")}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) setSiteSearch("")
        }}
      >
        <CommandInput
          placeholder={t("Type a command or search...")}
          onValueChange={setSiteSearch}
        />
        <CommandList className="max-h-[420px]">
          <CommandEmpty>{t("No results found.")}</CommandEmpty>

          {/* ── Most Recent Sites: top 3 by analysis time ────────────────── */}
          {recentSites.length > 0 && (
            <>
              <CommandGroup heading={t("Most Recent Sites")}>
                {recentSites.map(([domain, data]) => (
                  <SiteItem key={String(domain)} domain={domain} data={data} />
                ))}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          {/* ── Pages ────────────────────────────────────────────────────── */}
          <CommandGroup heading={t("Pages")}>
            <CommandItem value={`${t("Overview")} overview dashboard home`} onSelect={() => goTo("/overview")}>
              <LayoutGrid className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Overview")}</span>
            </CommandItem>
            <CommandItem value={`${t("Your Footprint")} footprint exposure data sites trackers what you shared`} onSelect={() => goTo("/exposure")}>
              <Footprints className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Your Footprint")}</span>
            </CommandItem>
            <CommandItem value={`${t("Rankings & Stats")} rankings stats sites analysis`} onSelect={() => goTo("/rankings")}>
              <BarChart2 className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Rankings & Stats")}</span>
            </CommandItem>
            <CommandItem value={`${t("Help & Documentation")} help documentation faq guide support`} onSelect={() => goTo("/help")}>
              <HelpCircle className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Help & Documentation")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Quick Actions ─────────────────────────────────────────────── */}
          <CommandGroup heading={t("Quick Actions")}>
            <CommandItem value={`${t("Lock Extension")} lock extension vault security`} onSelect={handleLockExtension}>
              <Lock className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Lock Extension")}</span>
            </CommandItem>
            <CommandItem value={`${t("Export Data")} export data backup download json`} onSelect={handleExportData}>
              <Download className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Export Data")}</span>
            </CommandItem>
            <CommandItem value={`${t("Clear Activity Logs")} clear activity logs delete events`} onSelect={handleClearLogs}>
              <Trash2 className="mr-2 h-4 w-4 shrink-0 text-destructive-text" />
              <span className="text-destructive-text">{t("Clear Activity Logs")}</span>
            </CommandItem>
            <CommandItem value={`${t("Reset Privacy Score")} reset privacy score ups history`} onSelect={handleResetScore}>
              <RotateCcw className="mr-2 h-4 w-4 shrink-0 text-destructive-text" />
              <span className="text-destructive-text">{t("Reset Privacy Score")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Appearance & Display ──────────────────────────────────────── */}
          <CommandGroup heading={t("Appearance & Display")}>
            <CommandItem value={`${t("Theme")} theme dark light system mode color`} onSelect={() => openSettings("appearance")}>
              <Palette className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Theme")}</span>
            </CommandItem>
            <CommandItem value={`${t("Display Mode")} display mode popup sidebar panel view`} onSelect={() => openSettings("appearance")}>
              <MonitorSmartphone className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Display Mode")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Privacy & Security ────────────────────────────────────────── */}
          <CommandGroup heading={t("Privacy & Security")}>
            <CommandItem value={`${t("Extension Enabled")} extension enabled enable disable pause toggle on off`} onSelect={() => openSettings("privacy")}>
              <Power className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Extension Enabled")}</span>
            </CommandItem>
            <CommandItem value={`${t("PII Detection")} pii detection privacy monitor personal data`} onSelect={() => openSettings("privacy")}>
              <ShieldUser className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("PII Detection")}</span>
            </CommandItem>
            <CommandItem value={`${t("Vault Auto-Lock")} vault auto-lock auto lock timeout`} onSelect={() => openSettings("privacy")}>
              <Lock className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Vault Auto-Lock")}</span>
            </CommandItem>
            <CommandItem value={`${t("Safety Threshold")} safety threshold alert level risk trigger`} onSelect={() => openSettings("privacy")}>
              <AlertTriangle className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Safety Threshold")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Notifications ─────────────────────────────────────────────── */}
          <CommandGroup heading={t("Notifications")}>
            <CommandItem value={`${t("Alert Level")} notifications alert level silent balanced aggressive`} onSelect={() => openSettings("notifications")}>
              <Bell className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Alert Level")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Domain Lists ──────────────────────────────────────────────── */}
          <CommandGroup heading={t("Domain Lists")}>
            <CommandItem value={`${t("Allowed and flagged")} allow block whitelist blacklist allowed blocked sites exceptions trusted`} onSelect={() => openSettings("domain-lists")}>
              <Globe className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Allowed and flagged")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Data & Storage ────────────────────────────────────────────── */}
          <CommandGroup heading={t("Data & Storage")}>
            <CommandItem value={`${t("Data Retention")} data retention logs keep days delete duration`} onSelect={() => openSettings("data")}>
              <Database className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Data Retention")}</span>
            </CommandItem>
            <CommandItem value={`${t("Ratings Refresh")} ratings refresh database update schedule tracker tosdr frequency`} onSelect={() => openSettings("data")}>
              <RefreshCw className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Ratings Refresh")}</span>
            </CommandItem>
            <CommandItem value={`${t("Storage Used")} storage used usage size quota disk`} onSelect={() => openSettings("data")}>
              <HardDrive className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("Storage Used")}</span>
            </CommandItem>
            <CommandItem value={`${t("About TraceGuard")} about version info traceguard extension`} onSelect={() => openSettings("about")}>
              <Info className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{t("About TraceGuard")}</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          {/* ── Analyzed Sites: top 10 by visit count, or all matches in search ─ */}
          {visibleSites.length > 0 && (
            <CommandGroup heading={t("Analyzed Sites")}>
              {(siteSearch.trim() ? visibleSites : visibleSites.slice(0, 10)).map(([domain, data]) => (
                <SiteItem key={String(domain)} domain={domain} data={data} />
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>

      {/* Site Details Panel */}
      <SiteDetailsPanel
        siteData={selectedSiteData}
        legacyDetails={selectedSiteData?.detectionDetails}
        domain={selectedDomain}
        timestamp={Number(selectedSiteData?.lastAnalyzed) || 0}
        wss={selectedSiteData?.wss || 0}
        safetyLevel={getSafetyLevel(selectedSiteData?.wss || 0)}
        open={isSitePanelOpen}
        onOpenChange={setIsSitePanelOpen}
      />

      <ExportDataDialog open={exportOpen} onOpenChange={setExportOpen} />

      <AlertDialog
        open={pendingConfirm !== null}
        onOpenChange={(next) => {
          if (!next) setPendingConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = pendingConfirm
                setPendingConfirm(null)
                void action?.onConfirm()
              }}
            >
              {pendingConfirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
