import React from "react"
import { Link, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ArrowLeft, Building2, Fingerprint, Key, ShieldAlert } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/traceguard/empty-state"
import { LoadingSpinner } from "@/components/ui/pending"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useSiteDetails } from "@/components/traceguard/site-details-context"
import { buildCompanyProfile } from "@/lib/company-profile"
import { categoryLabelKey } from "@/lib/exposure"
import { getSafetyLabel, getSafetyLevel } from "@/lib/risk-utils"
import { useExposureReport } from "@/lib/useStorage"
import { cn } from "@/lib/utils"

function safetyBadgeClass(wss: number): string {
    switch (getSafetyLevel(wss)) {
        case "excellent":
        case "good":
            return "border-success/30 bg-success/10 text-success-text"
        case "fair":
            return "border-warning/30 bg-warning/10 text-warning-text"
        case "poor":
            return "border-alert/30 bg-alert/10 text-alert-text"
        default:
            return "border-destructive/30 bg-destructive/10 text-destructive-text"
    }
}

function SectionTitle({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
    return (
        <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {children}
        </h3>
    )
}

function BadgeList({ values, empty }: { values: string[]; empty: string }) {
    if (values.length === 0) {
        return <p className="text-xs text-muted-foreground">{empty}</p>
    }
    return (
        <div className="flex flex-wrap gap-1.5">
            {values.map(value => (
                <Badge key={value} variant="outline" className="px-2 py-0.5 text-xs font-normal shadow-none">
                    {value}
                </Badge>
            ))}
        </div>
    )
}

export default function CompanyPage() {
    const { t, i18n } = useTranslation()
    const { organization: rawOrganization } = useParams<{ organization: string }>()
    const { openSiteDetails } = useSiteDetails()
    const { report, siteCache, isLoading } = useExposureReport()
    const organization = rawOrganization ?? ""

    const profile = React.useMemo(
        () => organization
            ? buildCompanyProfile({ organization, report, siteCache })
            : null,
        [organization, report, siteCache]
    )

    const formatDate = (value: number | null) => {
        if (value === null) return "—"
        return new Date(value).toLocaleDateString(i18n.language, {
            month: "short",
            day: "numeric",
            year: "numeric",
        })
    }

    if (isLoading) {
        return (
            <div className="flex min-h-[40vh] items-center justify-center">
                <LoadingSpinner label={t("Loading company details")} />
            </div>
        )
    }

    if (!profile || profile.siteCount === 0) {
        return (
            <div className="flex flex-col gap-6">
                <Link
                    to="/exposure"
                    className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    {t("Back to Your Footprint")}
                </Link>
                <Card>
                    <CardContent>
                        <EmptyState
                            icon={Building2}
                            title={t("No company data")}
                            description={t("This company has no recorded tracker activity on your sites.")}
                        />
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
                <Link
                    to="/exposure"
                    className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    {t("Back to Your Footprint")}
                </Link>
                <div className="flex items-start gap-3">
                    <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <Building2 className="size-5 text-muted-foreground" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                        <h1 className="truncate text-3xl font-bold tracking-tight">{profile.organization}</h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {profile.siteCount === 1
                                ? t("Tracker code from this company loaded on one of your sites.")
                                : t("Tracker code from this company loaded on {{count}} of your sites.", { count: profile.siteCount })}
                        </p>
                    </div>
                </div>
                {profile.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {profile.categories.map(category => (
                            <Badge key={category} variant="secondary" className="px-2 py-0.5 text-xs font-normal shadow-none">
                                {t(categoryLabelKey(category))}
                            </Badge>
                        ))}
                    </div>
                )}
            </div>

            <section aria-label={t("Company summary")} className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                {[
                    { label: t("Sites covered"), value: profile.siteCount },
                    { label: t("Tracker resources"), value: profile.trackerCount },
                    { label: t("Cookies"), value: profile.cookieCount },
                    { label: t("Fingerprinting"), value: profile.fingerprintingCount },
                ].map(stat => (
                    <div key={stat.label} className="rounded-lg border bg-card p-4">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            {stat.label}
                        </p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{stat.value}</p>
                    </div>
                ))}
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
                <Card>
                    <CardHeader>
                        <CardTitle>{t("What it collected")}</CardTitle>
                        <CardDescription>
                            {t("The tracker domains, cookies, and fingerprinting techniques recorded for this company.")}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-1.5">
                            <SectionTitle icon={Building2}>{t("Tracker domains")}</SectionTitle>
                            <BadgeList values={profile.trackerDomains} empty={t("No tracker domains recorded.")} />
                        </div>
                        <div className="space-y-1.5 border-t pt-4">
                            <SectionTitle icon={Key}>{t("Cookies")}</SectionTitle>
                            <BadgeList values={profile.cookieNames} empty={t("No cookies recorded for this company.")} />
                        </div>
                        <div className="space-y-1.5 border-t pt-4">
                            <SectionTitle icon={Fingerprint}>{t("Fingerprinting techniques")}</SectionTitle>
                            <BadgeList values={profile.fingerprintingTechniques} empty={t("No fingerprinting recorded for this company.")} />
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>{t("Your data on these sites")}</CardTitle>
                        <CardDescription>
                            {t("Kinds of personal data you entered on the sites where this company loaded.")}
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <BadgeList
                            values={profile.dataTypes.map(fieldType => t(fieldType))}
                            empty={t("No personal data was entered on these sites.")}
                        />
                    </CardContent>
                </Card>
            </div>

            <Card role="region" aria-label={t("Sites it was seen on")}>
                <CardHeader>
                    <CardTitle>{t("Sites it was seen on")}</CardTitle>
                    <CardDescription>
                        {t("Open a site to see its full analysis and the data you entered there.")}
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="border-t">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="pl-6">{t("Site")}</TableHead>
                                    <TableHead>{t("Safety")}</TableHead>
                                    <TableHead className="hidden md:table-cell">{t("Data held")}</TableHead>
                                    <TableHead className="hidden pr-6 lg:table-cell">{t("Last seen")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {profile.sites.map(site => (
                                    <TableRow key={site.domain}>
                                        <TableCell className="max-w-[150px] py-3 pl-6 align-top">
                                            <button
                                                type="button"
                                                title={site.domain}
                                                aria-label={`${t("View details")}: ${site.domain}`}
                                                onClick={() => openSiteDetails(site.domain)}
                                                className="block max-w-full truncate text-left text-sm font-medium hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            >
                                                {site.domain}
                                            </button>
                                            {site.dataTypes.length > 0 && (
                                                <div className="mt-1 flex flex-wrap gap-1 md:hidden">
                                                    {site.dataTypes.map(fieldType => (
                                                        <Badge key={fieldType} variant="secondary" className="px-1.5 py-0 text-[11px] font-normal shadow-none">
                                                            {t(fieldType)}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell className="py-3 align-top">
                                            {site.wss !== null ? (
                                                <Badge
                                                    variant="outline"
                                                    className={cn("px-1.5 py-0 text-[11px] font-medium shadow-none", safetyBadgeClass(site.wss))}
                                                >
                                                    {site.wss} {t(getSafetyLabel(getSafetyLevel(site.wss)))}
                                                </Badge>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">{t("Not analyzed")}</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="hidden py-3 align-top md:table-cell">
                                            <div className="flex max-w-[220px] flex-wrap gap-1">
                                                {site.dataTypes.length > 0 ? site.dataTypes.map(fieldType => (
                                                    <Badge key={fieldType} variant="secondary" className="px-1.5 py-0 text-[11px] font-normal shadow-none">
                                                        {t(fieldType)}
                                                    </Badge>
                                                )) : (
                                                    <span className="text-xs text-muted-foreground">—</span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="hidden py-3 pr-6 align-top text-xs text-muted-foreground lg:table-cell">
                                            {formatDate(site.lastSeen)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                    {t("This is a record of code that loaded on your sites. It does not show what the company did with it.")}
                </p>
            </div>
        </div>
    )
}
