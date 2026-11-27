"use client";

import { Suspense, useState, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { ZoneSummarySeriesTable } from "./zone-summary-series-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getZoneSummarySeriesData } from "@/lib/actions";

export type ZoneSummarySeriesItem = {
    zoneName: string;
    count1: number;
    count2: number;
    count3: number;
    total: number;
};

function ZoneSummarySeriesContent() {
    const { user } = useUser();
    const [summaryData, setSummaryData] = useState<ZoneSummarySeriesItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getZoneSummarySeriesData(userProfile.company)
                .then(data => setSummaryData(data))
                .finally(() => setIsLoading(false));
        }
    }, [userProfile]);

    return (
        <>
            <PageHeader
                title="Resumen por Zona (Series)"
                description="Cantidades totales de series escaneadas para cada zona."
            >
                <ExportButton data={summaryData} filename="resumen-por-zona-series" disabled={isLoading}/>
            </PageHeader>
            <ZoneSummarySeriesTable data={summaryData} />
        </>
    );
}

function ZoneSummarySeriesSkeleton() {
    return (
        <Card>
            <CardHeader>
                <Skeleton className="h-8 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
            </CardHeader>
            <CardContent>
                <div className="space-y-2">
                   <Skeleton className="h-12 w-full" />
                   <Skeleton className="h-12 w-full" />
                   <Skeleton className="h-12 w-full" />
                </div>
            </CardContent>
        </Card>
    );
}

export default function ZoneSummarySeriesPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<ZoneSummarySeriesSkeleton />}>
                <ZoneSummarySeriesContent />
            </Suspense>
        </div>
    );
}
