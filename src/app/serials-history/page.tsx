
"use client";

import { Suspense } from "react";
import { SerialsHistoryClient } from "./serials-history-client";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import PageHeader from "@/components/page-header";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";

function SerialsHistorySkeleton() {
    return (
        <>
            <PageHeader
                title="Historial de Escaneos de Series"
                description="Un registro detallado de cada número de serie escaneado."
            >
                 <Skeleton className="h-9 w-32" />
            </PageHeader>
            <Card>
                <CardHeader>
                    <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                        <div>
                            <Skeleton className="h-7 w-48" />
                            <Skeleton className="h-4 w-64 mt-2" />
                        </div>
                         <Skeleton className="h-10 w-full sm:max-w-xs" />
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="space-y-2">
                        <Skeleton className="h-12 w-full" />
                        <Skeleton className="h-12 w-full" />
                        <Skeleton className="h-12 w-full" />
                        <Skeleton className="h-12 w-full" />
                    </div>
                </CardContent>
            </Card>
        </>
    );
}

function SerialsHistoryContent() {
    const { user } = useUser();
    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);

    if (isUserLoading || !userProfile?.company) {
        return <SerialsHistorySkeleton />;
    }

    return <SerialsHistoryClient company={userProfile.company} />;
}

export default function SerialsHistoryPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<SerialsHistorySkeleton />}>
                <SerialsHistoryContent />
            </Suspense>
        </div>
    );
}
