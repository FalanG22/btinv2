"use client";

import { useMemo, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { SkuSummaryByZoneClient } from "./sku-summary-by-zone-client";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import type { SkuSummaryItem, Zone, User as AppUser } from "@/lib/data";
import { doc } from "@/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { getZones, getSkuSummaryByZoneData, getSkuSummaryByZonePageData } from "@/lib/actions";

function SkuSummaryByZoneContent() {
    const searchParams = useSearchParams();
    const zoneId = searchParams.get('zoneId');
    const { user } = useUser();
    const [summaryData, setSummaryData] = useState<SkuSummaryItem[]>([]);
    const [zones, setZones] = useState<Zone[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getSkuSummaryByZonePageData(userProfile.company, zoneId).then(([zonesData, summaryData]) => {
                setZones(zonesData);
                setSummaryData(summaryData);
            }).finally(() => {
                setIsLoading(false);
            });
        }
    }, [userProfile, zoneId]);
    
    return (
      <SkuSummaryByZoneClient 
          initialData={summaryData}
          zones={zones}
          isLoading={isLoading || isUserLoading}
      />
    );
}

function SkuSummaryByZoneSkeleton() {
    return (
        <div>
            <Skeleton className="h-10 w-1/2 mb-4" />
            <Skeleton className="h-96 w-full" />
        </div>
    );
}

export default function SkuSummaryByZonePage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<SkuSummaryByZoneSkeleton />}>
                <SkuSummaryByZoneContent />
            </Suspense>
        </div>
    );
}
