"use client"

import { type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"


import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar"

export function NavMain({
  items,
}: {
  items: {
    title: string
    url: string
    icon?: LucideIcon
    isActive?: boolean
    onClick?: () => void
    items?: {
      title: string
      url: string
      onClick?: () => void
    }[]
  }[]
}) {
  const { t } = useTranslation()
  const { isMobile, setOpenMobile } = useSidebar()
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false)
  }
  const routeFor = (url: string) => url.replace(/^#/, "")
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="sr-only">{t("Navigation")}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => {
          if (item.items && item.items.length > 0) {
            return (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  tooltip={t(item.title)}
                  onClick={item.onClick ? () => { item.onClick?.(); closeMobile() } : undefined}
                  asChild={!item.onClick}
                  isActive={item.isActive}
                >
                  {item.onClick ? (
                    <>
                      {item.icon && <item.icon />}
                      <span>{t(item.title)}</span>
                    </>
                  ) : (
                    <Link
                      to={routeFor(item.url)}
                      onClick={closeMobile}
                      aria-current={item.isActive ? "page" : undefined}
                    >
                      {item.icon && <item.icon />}
                      <span>{t(item.title)}</span>
                    </Link>
                  )}
                </SidebarMenuButton>
                <SidebarMenuSub>
                  {item.items?.map((subItem) => (
                    <SidebarMenuSubItem key={subItem.title}>
                      <SidebarMenuSubButton asChild>
                        {subItem.onClick ? (
                          <a href={subItem.url} onClick={(e) => {
                            e.preventDefault()
                            subItem.onClick?.()
                            closeMobile()
                          }}>
                            <span>{t(subItem.title)}</span>
                          </a>
                        ) : (
                          <Link to={routeFor(subItem.url)} onClick={closeMobile}>
                            <span>{t(subItem.title)}</span>
                          </Link>
                        )}
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              </SidebarMenuItem>
            )
          }

          return (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton
                tooltip={t(item.title)}
                onClick={item.onClick ? () => { item.onClick?.(); closeMobile() } : undefined}
                asChild={!item.onClick}
                isActive={item.isActive}
              >
                {item.onClick ? (
                  <>
                    {item.icon && <item.icon />}
                    <span>{t(item.title)}</span>
                  </>
                ) : (
                  <Link
                    to={routeFor(item.url)}
                    onClick={closeMobile}
                    aria-current={item.isActive ? "page" : undefined}
                  >
                    {item.icon && <item.icon />}
                    <span>{t(item.title)}</span>
                  </Link>
                )}
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
