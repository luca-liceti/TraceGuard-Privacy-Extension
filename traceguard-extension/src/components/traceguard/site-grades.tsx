import { useTranslation } from "react-i18next"

import { getSafetyConfig, getSafetyLevel } from "@/lib/risk-utils"
import { getSafetyBarColor } from "@/lib/theme-utils"
import { cn } from "@/lib/utils"

/**
 * The two site grades, side by side, in one compact strip.
 *
 * Each grade keeps its own scale and color: a number out of 100, the band word
 * (Good, Fair, and so on), and a bar for the score. A missing grade names that
 * state instead of showing a bare question mark. Both the dashboard details
 * panel and the side panel render this same strip so the two cannot drift.
 */
function GradeCell({ label, score }: { label: string; score: number | null }) {
    const { t } = useTranslation()
    const config = score === null ? null : getSafetyConfig(score)
    const barColor = score === null ? "bg-muted" : getSafetyBarColor(getSafetyLevel(score))
    const width = score === null ? 0 : Math.max(0, Math.min(100, score))

    return (
        <div className="flex min-w-0 flex-col gap-1.5 px-3 py-2.5">
            <dt className="text-[11px] font-medium leading-tight text-muted-foreground">{label}</dt>
            <dd className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    {config === null ? (
                        <>
                            <span className="text-lg font-semibold leading-none tabular-nums text-muted-foreground" aria-hidden="true">
                                —
                            </span>
                            <span className="text-[11px] font-medium text-muted-foreground">{t("No score")}</span>
                        </>
                    ) : (
                        <>
                            <span className="flex items-baseline gap-1">
                                <span className={cn("text-lg font-semibold leading-none tabular-nums", config.color)}>
                                    {score}
                                </span>
                                <span className="text-[11px] text-muted-foreground">/ 100</span>
                            </span>
                            <span className={cn("text-[11px] font-medium", config.color)}>
                                {t(config.label)}
                            </span>
                        </>
                    )}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div className={cn("h-full rounded-full", barColor)} style={{ width: `${width}%` }} />
                </div>
            </dd>
        </div>
    )
}

export function SiteGradesSummary({ safety, data }: { safety: number | null; data: number | null }) {
    const { t } = useTranslation()

    return (
        <dl className="mt-3 grid max-w-md grid-cols-2 divide-x divide-border overflow-hidden rounded-lg border bg-muted/20">
            <GradeCell label={t("Safe from scams")} score={safety} />
            <GradeCell label={t("Respects your data")} score={data} />
        </dl>
    )
}
