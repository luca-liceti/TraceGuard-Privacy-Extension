import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  LayoutGrid,
  BarChart2,
  Footprints,
  ShieldUser,
} from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavFooter } from "@/components/nav-footer"
import { useLocation } from "react-router-dom"
import { useUserName } from "@/lib/useStorage"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@/components/ui/sidebar"

// This is the dashboard data
const data = {
  navMain: [
    {
      title: "Overview",
      url: "#/overview",
      icon: LayoutGrid,
      isActive: false,
    },
    {
      title: "Your Footprint",
      url: "#/exposure",
      icon: Footprints,
      isActive: false,
    },
    {
      title: "Rankings & Stats",
      url: "#/rankings",
      icon: BarChart2,
      isActive: false,
    },
  ],
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { t } = useTranslation()
  const userName = useUserName()
  const location = useLocation()

  const navItems = React.useMemo(() => {
    return data.navMain.map(item => ({
      ...item,
      isActive: location.pathname.includes(item.url.replace("#", ""))
    }))
  }, [location.pathname])

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            {/* Static brand row: a div keeps it out of the tab order and stops
                the mobile sheet from focusing a control that does nothing. */}
            <SidebarMenuButton size="lg" className="pointer-events-none" asChild>
              <div>
                {/* Negative margins apply in the docked and overlay sides
                    alike, so the logo centers on the nav icons and the title
                    starts on the same line as the nav labels. The collapsed
                    rail restores normal margins to center the icon. */}
                <div className="flex aspect-square size-8 items-center justify-center -mx-2 group-data-[collapsible=icon]:mx-0">
                  <ShieldUser className="size-6 text-foreground" />
                </div>
                <div className="flex min-w-0 flex-1 items-center text-left text-sm leading-tight">
                  {/* One truncation point for the whole title: long translations
                      such as "Tableau de bord" used to be cut mid-word. */}
                  {/* 16px, not 18px: the 15rem sidebar gives the title about
                      183px, and the wider fallback face used when Inter is not
                      installed pushed 18px past that, so the last letters were
                      ellipsized. Tight tracking keeps extra room. */}
                  <span
                    className="truncate font-semibold text-base tracking-tight text-foreground"
                    title={`${t("TraceGuard")} ${t("Dashboard")}`}
                  >
                    {t("TraceGuard")} <span className="text-muted-foreground">{t("Dashboard")}</span>
                  </span>
                </div>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navItems} />
      </SidebarContent>
      <SidebarFooter>
        <NavFooter user={{ name: userName || t("User"), email: "TraceGuard Vault" }} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
