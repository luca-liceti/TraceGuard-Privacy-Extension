import { useTranslation } from "react-i18next"
import { Settings } from "lucide-react"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { ThemeToggle } from "@/components/theme-toggle"
import { NotificationDropdown } from "@/components/traceguard/notifications"
import { SearchCommand } from "@/components/traceguard/search-command"
import { useSettingsModal } from "@/components/traceguard/settings-context"

export function SiteHeader() {
  const { t } = useTranslation()
  const { setSettingsOpen } = useSettingsModal()

  return (
    <header className="group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 flex h-12 shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear">
      <div className="flex w-full items-center gap-1 px-4 md:gap-2 md:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mx-2 data-[orientation=vertical]:h-4"
        />
        <div className="min-w-0 flex-1 sm:max-w-64"><SearchCommand /></div>
        <div className="ml-auto flex items-center gap-2">
          <NotificationDropdown />
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("Settings")}
            title={t("Settings")}
            onClick={(event) => setSettingsOpen(true, event.currentTarget)}
          >
            <Settings aria-hidden="true" />
          </Button>
        </div>
      </div>
    </header>
  )
}
