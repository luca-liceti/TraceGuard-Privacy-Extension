import { useTranslation } from "react-i18next"

import { getSafetyConfig } from "@/lib/risk-utils"
import { cn } from "@/lib/utils"

/**
 * The two site grades as a plain two-column summary.
 *
 * Each column shows only the grade name and its score out of 100, colored by
 * band. Boxes, band words, and bars repeated the same reading three ways. A
 * missing grade names that state instead of showing a bare question mark.
 */
function GradeCell({ label, score }: { label: string; score: number | null }) {
    const { t } = useTranslation()
    const config = score === null ? null : getSafetyConfig(score)

    return (
        <div className="flex min-w-0 flex-col gap-1">
            <dt className="text-[11px] font-medium leading-tight text-muted-foreground">{label}</dt>
            <dd className="flex items-baseline gap-1">
                {config === null ? (
                    <>
                        <span className="text-lg font-semibold leading-none tabular-nums text-muted-foreground" aria-hidden="true">
                            —
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">{t("No score")}</span>
                    </>
                ) : (
                    <>
                        <span className={cn("text-lg font-semibold leading-none tabular-nums", config.color)}>
                            {score}
                        </span>
                        <span className="text-[11px] text-muted-foreground">/ 100</span>
                    </>
                )}
            </dd>
        </div>
    )
}

export function SiteGradesSummary({ safety, data }: { safety: number | null; data: number | null }) {
    const { t } = useTranslation()

    return (
        <dl className="mt-3 grid max-w-sm grid-cols-2 gap-x-6">
            <GradeCell label={t("Safe from scams")} score={safety} />
            <GradeCell label={t("Respects your data")} score={data} />
        </dl>
    )
}
