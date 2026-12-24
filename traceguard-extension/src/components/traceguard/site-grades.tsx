import { useTranslation } from "react-i18next"

import { MetricGrid, MetricItem } from "@/components/traceguard/metric-tile"
import { UI } from "@/lib/design-tokens"
import { getSafetyConfig } from "@/lib/risk-utils"
import { cn } from "@/lib/utils"

const SCALE_CLASS = cn("font-normal", UI.mutedText)

/**
 * The two site grades as two compact summary tiles, always side by side.
 *
 * Each tile shows the grade name and its score out of 100, colored by band.
 * The shared metric primitive owns the label and number scale. The side panel
 * is narrow, so stacking the tiles wastes most of each row. A missing grade
 * names that state instead of showing a bare question mark.
 */
function GradeValue({ score }: { score: number | null }) {
    const { t } = useTranslation()

    if (score === null) {
        return (
            <>
                <span className="text-muted-foreground" aria-hidden="true">—</span>
                <span className={SCALE_CLASS}>{t("No score")}</span>
            </>
        )
    }

    const config = getSafetyConfig(score)
    return (
        <>
            <span className={config.color}>{score}</span>
            <span className={SCALE_CLASS}>/ 100</span>
        </>
    )
}

export function SiteGradesSummary({ safety, data, note }: { safety: number | null; data: number | null; note?: string | null }) {
    const { t } = useTranslation()
    const grades = [
        { label: t("Safe from scams"), score: safety },
        { label: t("Respects your data"), score: data },
    ]

    return (
        <div className="mt-3 max-w-sm">
            <MetricGrid className="grid-cols-2 gap-2">
                {grades.map(({ label, score }) => (
                    <MetricItem
                        key={label}
                        className="rounded-md bg-muted/40 p-3"
                        label={label}
                        value={<GradeValue score={score} />}
                    />
                ))}
            </MetricGrid>
            {note && (
                <p className="mt-2 text-xs text-muted-foreground">{note}</p>
            )}
        </div>
    )
}
