import { useTranslation } from "react-i18next"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { getSafetyBarColor } from "@/lib/theme-utils"
import { getScoreStatus, getStatusConfig } from "@/lib/risk-utils"

export function ScoreRing({ ups }: { ups: number }) {
    const { t } = useTranslation();
    // Draw the bar at the score's place on the 0 to 100 scale right away.
    const score = Math.max(0, Math.min(100, Number.isFinite(ups) ? ups : 0));

    return (
        <Card>
            <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">{t("Privacy Score")}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
                <div className="flex items-baseline gap-1">
                    <span className={`text-3xl font-bold tabular-nums ${getStatusConfig(score).color}`}>
                        {score}
                    </span>
                    <span className="text-xs text-muted-foreground">/ 100</span>
                </div>
                <div
                    role="progressbar"
                    aria-label={t("Privacy Score")}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={score}
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                    <div
                        className={`h-full rounded-full ${getSafetyBarColor(getScoreStatus(score))}`}
                        style={{ width: `${score}%` }}
                    />
                </div>
            </CardContent>
        </Card>
    );
}
