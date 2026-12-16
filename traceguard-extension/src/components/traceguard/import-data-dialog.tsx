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
import { captureError } from "@/lib/diagnostics"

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
    const [allowPlaintext, setAllowPlaintext] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const reset = () => {
        setPassword("")
        setSelectedFile(null)
        setError("")
        setAllowPlaintext(false)
        if (fileInputRef.current) fileInputRef.current.value = ""
    }

    // Selecting a file only validates and stages it. Importing starts from the
    // explicit Import button, so a stray pick cannot replace stored data.
    const handleFile = (file: File | undefined) => {
        if (!file) return
        setError("")
        if (file.size > MAX_BACKUP_BYTES) {
            setSelectedFile(null)
            setError(t("This backup is too large to import (50 MB limit)."))
            if (fileInputRef.current) fileInputRef.current.value = ""
            return
        }
        setSelectedFile(file)
    }

    const handleImport = async () => {
        if (!selectedFile || importing) return
        setError("")
        setImporting(true)
        try {
            const text = await selectedFile.text()
            const restored = await importAllData(
                text,
                password.length > 0 ? password : null,
                { allowPlaintext },
            )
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
                    <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-text">
                        {t("Importing replaces matching stored data on this device. It does not merge with newer activity.")}
                    </p>

                    <div className="grid gap-2">
                        <Label htmlFor="import-file">{t("Backup file")}</Label>
                        <input
                            ref={fileInputRef}
                            id="import-file"
                            type="file"
                            accept="application/json,.json"
                            onChange={(e) => handleFile(e.target.files?.[0])}
                            disabled={importing}
                            className="block w-full text-sm text-muted-foreground file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-medium file:text-primary-foreground hover:file:opacity-90"
                        />
                    </div>

                    <label className="flex items-start gap-2 text-sm text-muted-foreground">
                        <input
                            type="checkbox"
                            checked={allowPlaintext}
                            onChange={(e) => setAllowPlaintext(e.target.checked)}
                            disabled={importing}
                            className="mt-0.5"
                        />
                        <span>{t("This file is not encrypted. Import its data anyway.")}</span>
                    </label>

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

                    {selectedFile && (
                        <p className="text-sm text-muted-foreground break-words">
                            {t("Selected:")} {selectedFile.name}
                        </p>
                    )}
                    {error && <p role="alert" className="text-sm text-destructive-text">{error}</p>}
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
                    <Button onClick={() => void handleImport()} disabled={!selectedFile || importing}>
                        {importing ? t("Importing...") : t("Import")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
