"use client"

import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "@/components/ui/toast"

import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import { importAllData, MAX_BACKUP_BYTES } from "@/lib/export"
import { captureError, logEvent } from "@/lib/diagnostics"
import { clearCachedPolicyReports } from "@/lib/ai/policy-report-cache"

export function ImportDataDialog({
    open,
    onOpenChange,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const { t } = useTranslation()
    const [password, setPassword] = useState("")
    const [selectedFile, setSelectedFile] = useState<File | null>(null)
    const [error, setError] = useState("")
    const [importing, setImporting] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const reset = () => {
        setPassword("")
        setSelectedFile(null)
        setError("")
        if (fileInputRef.current) fileInputRef.current.value = ""
    }

    const handleFileSelection = (file: File | undefined) => {
        if (!file) return
        setError("")
        setSelectedFile(file)
    }

    const handleImport = async () => {
        if (!selectedFile) return
        setError("")
        if (selectedFile.size > MAX_BACKUP_BYTES) {
            setError(t("This backup is too large to import (50 MB limit)."))
            return
        }
        setImporting(true)
        try {
            const text = await selectedFile.text()
            const restored = await importAllData(text, password.length > 0 ? password : null)

            // Imported settings are written straight to storage by importAllData.
            // The worker still has to apply display mode and refresh schedules,
            // and the dashboard follows the settings storage change for the theme.
            if (restored.includes('settings')) {
                const stored = await chrome.storage.local.get<{ settings?: unknown }>('settings')
                if (stored.settings && typeof stored.settings === 'object') {
                    // The backup does not carry the local policy report cache, so
                    // drop reports from the previous setup before applying this one.
                    void clearCachedPolicyReports()
                    try {
                        await chrome.runtime.sendMessage({
                            type: 'SETTINGS_CHANGED',
                            settings: stored.settings,
                        })
                    } catch (error) {
                        logEvent('ui', 'warn', 'import_settings_apply_failed', 'Imported settings could not be applied to the background worker', {
                            error: error instanceof Error ? error.message : String(error),
                        })
                    }
                }
            }

            toast.add({
                type: "success",
                title: t("Data Imported"),
                description: t("Restored {{count}} data group(s) from your backup.", { count: restored.length }),
            })
            onOpenChange(false)
            reset()
        } catch (e) {
            captureError('dashboard', e, 'import_failed')
            setError(e instanceof Error ? e.message : t("Could not import data. Please try again."))
        } finally {
            setImporting(false)
        }
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) reset()
                onOpenChange(next)
            }}
        >
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("Import Data")}</DialogTitle>
                    <DialogDescription>
                        {t("Restore a TraceGuard JSON backup. Your vault must be unlocked.")}
                    </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 py-2">
                    <div className="grid gap-2">
                        <Label htmlFor="import-file">{t("Backup file")}</Label>
                        <Input
                            ref={fileInputRef}
                            id="import-file"
                            type="file"
                            accept="application/json,.json"
                            onChange={(e) => handleFileSelection(e.target.files?.[0])}
                            disabled={importing}
                            className="cursor-pointer text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1 file:text-sm file:font-medium file:text-primary-foreground hover:file:bg-primary/90"
                        />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="import-password">{t("Backup password (if encrypted)")}</Label>
                        <Input
                            id="import-password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t("Leave blank for unencrypted backups")}
                            disabled={importing}
                        />
                    </div>

                    {selectedFile && <p className="text-sm text-muted-foreground">{t("Selected:")} {selectedFile.name}</p>}
                    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                </div>

                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            onOpenChange(false)
                            reset()
                        }}
                        disabled={importing}
                    >
                        {t("Cancel")}
                    </Button>
                    <Button onClick={() => void handleImport()} disabled={importing || !selectedFile}>
                        {t("Import")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
