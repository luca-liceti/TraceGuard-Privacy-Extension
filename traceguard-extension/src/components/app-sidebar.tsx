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
  useSidebar,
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
  const { isMobile, setOpenMobile } = useSidebar()

  // A route change from any sidebar link, including the footer menu, closes the
  // mobile sheet. Clicks on the current route are handled in NavMain instead,
  // because they do not change the pathname.
  React.useEffect(() => {
    if (isMobile) setOpenMobile(false)
  }, [location.pathname, isMobile, setOpenMobile])

  const navItems = React.useMemo(() => {
    return data.navMain.map(item => {
      const target = item.url.replace(/^#/, "")
      const isActive = location.pathname === target
        || location.pathname.startsWith(`${target}/`)
        // A company page is part of the footprint flow.
        || (target === "/exposure" && location.pathname.startsWith("/company/"))
      return { ...item, url: target, isActive }
    })
  }, [location.pathname])

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="pointer-events-none">
              <div className="flex aspect-square size-8 items-center justify-center group-data-[state=expanded]:-ml-2 group-data-[state=expanded]:-mr-2">
                <ShieldUser className="size-6 text-foreground" />
              </div>
              <div className="flex min-w-0 flex-1 items-center text-left text-sm leading-tight">
                {/* One truncation point for the whole title: long translations
                    such as "Tableau de bord" used to be cut mid-word. */}
                {/* 16px, not 18px: the sidebar gives the title about 200px, and
                    the wider fallback face used when Inter is not installed
                    pushed 18px past that, so the last letters were ellipsized. */}
                <span
                  className="truncate font-semibold text-base text-foreground"
                  title={`${t("TraceGuard")} ${t("Dashboard")}`}
                >
                  {t("TraceGuard")} <span className="text-muted-foreground">{t("Dashboard")}</span>
                </span>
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
