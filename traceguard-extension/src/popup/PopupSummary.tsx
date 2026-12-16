import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/ui/pending";
import { useStoredSummary } from "@/hooks/use-stored-summary";
import { summaryFactsKey, summaryJobIsStale } from "@/lib/ai/summary-store";
import type { SummaryRequest } from "@/lib/ai/types";

/**
 * The stored result of the last summary job for this site. The popup never
 * starts the job, so closing it cannot cancel one. A result from older facts is
 * hidden until the side panel or dashboard refreshes it.
 */
export function PopupSummary({ request }: { request: SummaryRequest | null }) {
    const { t } = useTranslation();
    const entry = useStoredSummary(request);

    if (!request || !entry || entry.factsKey !== summaryFactsKey(request)) return null;

    const stale = summaryJobIsStale(entry);

    return (
        <Card className="border-primary/20">
            <CardContent className="p-4">
                <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-medium">{t("Summary")}</h2>
                </div>
                {entry.status === "running" && !stale ? (
                    <LoadingSpinner
                        label={t("Creating summary…")}
                        className="mt-2 text-sm text-muted-foreground"
                    />
                ) : stale ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                        {t("The summary did not finish. Open the side panel to try again.")}
                    </p>
                ) : entry.status === "error" ? (
                    <p role="alert" className="mt-2 text-sm text-destructive-text">
                        {entry.error || t("The local summary could not be created.")}
                    </p>
                ) : (
                    <>
                        <p className="mt-2 text-sm">{entry.text}</p>
                        <p className="mt-2 text-xs text-muted-foreground">
                            {t("Model: {{model}} · {{time}}", {
                                model: entry.model,
                                time: new Date(entry.generatedAt ?? entry.startedAt).toLocaleTimeString(),
                            })}
                        </p>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
