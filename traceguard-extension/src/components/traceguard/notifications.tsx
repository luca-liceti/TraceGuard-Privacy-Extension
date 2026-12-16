/**
 * =============================================================================
 * NOTIFICATIONS DROPDOWN - Alert Center
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This component shows the notification bell icon in the header. When clicked,
 * it shows a dropdown with all your recent privacy alerts and warnings.
 * 
 * NOTIFICATION TYPES (shown with different icons):
 * - Critical (Red triangle): Severe security issues
 * - Warning (Orange circle): Moderate concerns
 * - Info (Blue circle): General updates
 * 
 * FEATURES:
 * - Badge showing unread count (up to 99+)
 * - Click notification to navigate to relevant page
 * - "Mark all read" button to clear unread status
 * - Remove individual notifications with X button
 * - Scrollable list showing up to 10 recent notifications
 * - Empty state with helpful message
 * 
 * DATA SOURCE:
 * Uses useNotifications() hook which reads from chrome.storage.local
 * and provides methods to mark as read or remove notifications.
 * 
 * TIME FORMAT:
 * Shows relative time: "Just now", "5m ago", "2h ago", "3d ago"
 * =============================================================================
 */
"use client"

import { useNavigate } from "react-router-dom"
import { Bell, Check, AlertTriangle, AlertCircle, Info, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ScrollArea } from "@/components/ui/scroll-area"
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
import { useNotifications } from "@/lib/useStorage"
import { NotificationEvent } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

function formatTimeAgo(timestamp: number): string {
    const now = Date.now()
    const diff = now - timestamp
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return i18n.t('Just now')
    if (minutes < 60) return i18n.t('{{m}}m ago', { m: minutes })
    if (hours < 24) return i18n.t('{{h}}h ago', { h: hours })
    if (days < 7) return i18n.t('{{d}}d ago', { d: days })
    return new Date(timestamp).toLocaleDateString(i18n.language || undefined)
}

function getSeverityIcon(severity: NotificationEvent['severity']) {
    switch (severity) {
        case 'critical':
            return <AlertTriangle className="h-4 w-4 text-destructive-text" aria-hidden="true" />
        case 'warning':
            return <AlertCircle className="h-4 w-4 text-warning-text" aria-hidden="true" />
        case 'info':
        default:
            return <Info className="h-4 w-4 text-primary" aria-hidden="true" />
    }
}

function getSeverityDot(severity: NotificationEvent['severity']) {
    switch (severity) {
        case 'critical':
            return 'bg-destructive'
        case 'warning':
            return 'bg-warning'
        case 'info':
        default:
            return 'bg-primary'
    }
}

/**
 * Resolve a notification's title/message for display, translating via its
 * i18n keys (with interpolated params) when present, falling back to the
 * stored English text for older notifications.
 */
function localizeNotification(n: NotificationEvent, t: any): { title: string; message: string } {
    const params = n.params ? { ...n.params } : undefined;
    if (params && typeof params.fieldType === 'string') {
        params.fieldType = t(params.fieldType);
    }
    return {
        title: n.titleKey ? t(n.titleKey, params) : n.title,
        message: n.messageKey ? t(n.messageKey, params) : n.message,
    };
}

export function NotificationDropdown() {
    const { t } = useTranslation();
    const [confirmClearOpen, setConfirmClearOpen] = useState(false);
    const navigate = useNavigate()
    const {
        notifications,
        unreadCount,
        markAsRead,
        markAllAsRead,
        removeNotification,
        clearAll
    } = useNotifications()

    const handleNotificationClick = async (notification: NotificationEvent) => {
        // Mark as read
        await markAsRead(notification.id)

        // Navigate if there's an action URL
        if (notification.actionUrl) {
            navigate(notification.actionUrl)
        }
    }

    const recentNotifications = notifications.slice(0, 10)

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="sm"
                    className="relative size-8 p-2 focus-visible:ring-2"
                    aria-label={t("Notifications")}
                    title={t("Notifications")}
                >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    {unreadCount > 0 && (
                        <Badge
                            className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs bg-destructive text-destructive-foreground border-0"
                        >
                            {unreadCount > 99 ? '99+' : unreadCount}
                        </Badge>
                    )}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80" aria-label={t("Notifications")}>
                <div className="flex items-center justify-between pr-2">
                    <DropdownMenuLabel className="py-2">{t("Notifications")}</DropdownMenuLabel>
                    {unreadCount > 0 && (
                        <DropdownMenuItem
                            className="h-auto py-1 px-2 text-xs cursor-pointer"
                            onSelect={(e) => {
                                e.preventDefault()
                                markAllAsRead()
                            }}
                        >
                            <Check className="h-3 w-3 mr-1" aria-hidden="true" />
                            {t("Mark all read")}</DropdownMenuItem>
                    )}
                </div>
                <DropdownMenuSeparator />

                {recentNotifications.length > 0 ? (
                    <ScrollArea className="h-72">
                        {recentNotifications.map((notification) => {
                            const localized = localizeNotification(notification, t)
                            return (
                                <div
                                    key={notification.id}
                                    role="group"
                                    aria-label={localized.title}
                                    className={cn(
                                        "group flex items-start gap-1 pr-1.5 rounded-sm",
                                        !notification.read && "bg-accent/50"
                                    )}
                                >
                                    <DropdownMenuItem
                                        className="flex flex-1 min-w-0 items-start gap-2 p-3 cursor-pointer"
                                        onClick={() => handleNotificationClick(notification)}
                                        aria-label={`${localized.title}. ${t("Press Delete to remove")}`}
                                        aria-keyshortcuts="Delete"
                                        onKeyDown={(e) => {
                                            if (e.key === "Delete" || e.key === "Backspace") {
                                                e.preventDefault()
                                                e.stopPropagation()
                                                removeNotification(notification.id)
                                            }
                                        }}
                                    >
                                        <div className="flex-shrink-0 mt-0.5">
                                            {getSeverityIcon(notification.severity)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <p className={cn(
                                                    "text-sm truncate",
                                                    !notification.read && "font-medium"
                                                )}>
                                                    {localized.title}
                                                </p>
                                                {!notification.read && (
                                                    <span
                                                        aria-hidden="true"
                                                        className={cn(
                                                            "h-2 w-2 rounded-full flex-shrink-0",
                                                            getSeverityDot(notification.severity)
                                                        )}
                                                    />
                                                )}
                                            </div>
                                            <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                                                {localized.message}
                                            </p>
                                            <p className="text-xs text-muted-foreground mt-1.5">
                                                {formatTimeAgo(notification.timestamp)}
                                            </p>
                                        </div>
                                    </DropdownMenuItem>
                                    <Button
                                        type="button"
                                        role="menuitem"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={t("Dismiss notification")}
                                        title={`${t("Dismiss notification")}: ${localized.title}`}
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            removeNotification(notification.id)
                                        }}
                                        className="mt-2.5 h-6 w-6 shrink-0 text-muted-foreground opacity-70 transition-opacity hover:text-foreground hover:opacity-100 focus-visible:opacity-100"
                                    >
                                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Button>
                                </div>
                            )
                        })}
                    </ScrollArea>
                ) : (
                    <div className="py-8 text-center text-muted-foreground">
                        <Bell className="h-8 w-8 mx-auto mb-2 opacity-50" aria-hidden="true" />
                        <p className="text-sm">{t("No notifications yet")}</p>
                        <p className="text-xs mt-1">
                            {t("You'll see alerts for risky sites and PII detection here")}</p>
                    </div>
                )}

                {recentNotifications.length > 0 && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="justify-center text-destructive-text cursor-pointer"
                            onClick={(e) => {
                                e.preventDefault()
                                setConfirmClearOpen(true)
                            }}
                        >
                            {t("Clear all notifications")}</DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>

            <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("Clear all notifications?")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("This removes every notification from this device. It cannot be undone.")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => clearAll()}
                        >
                            {t("Clear all notifications")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </DropdownMenu>
    )
}

export default NotificationDropdown
