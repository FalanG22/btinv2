
"use client";

import { useEffect, useState, Suspense } from "react";
import SerialsClient from "./serials-client";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import type { Zone, User as AppUser } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { useSearchParams } from "next/navigation";
import { getZones } from "@/lib/actions";

function SerialsPageContent() {
    const { user } = useUser();
    const [zones, setZones] = useState<Zone[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    
    const searchParams = useSearchParams();
    const zoneId = searchParams.get('zoneId');
    const count = searchParams.get('count');
    const resume = searchParams.get('resume');

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getZones(userProfile.company)
                .then(data => {
                    setZones(data);
                })
                .catch(err => {
                    console.error("Error fetching zones:", err);
                    setError("No se pudieron cargar las zonas. Intenta actualizar el maestro en el panel de control.");
                })
                .finally(() => {
                    setIsLoading(false);
                });
        } else if (user && !userProfile) {
            setIsLoading(true); // Profile is still loading
        } else {
            setIsLoading(false); // No user or no company
        }
    }, [userProfile, user]);

    if (isLoading) {
        return (
            <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-8">
                <Skeleton className="h-10 w-64" />
                <Skeleton className="h-40 w-full" />
            </div>
        );
    }
    
    if (error) {
        return <p className="text-destructive">{error}</p>;
    }
    
    if (!isLoading && zones.length === 0) {
        return (
            <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-8">
                <h1 className="text-xl font-semibold">No se encontraron zonas</h1>
                <p className="text-muted-foreground">No hay zonas disponibles. Por favor, ve al "Panel de Control" y presiona "Actualizar Maestro", o crea nuevas zonas en la sección de "Zonas".</p>
            </div>
        )
    }

    return (
        <SerialsClient 
            zones={zones} 
            resumeZoneId={resume ? zoneId : null}
            resumeCount={resume ? (count ? parseInt(count) : null) : null}
        />
    );
}

export default function SerialsPage() {
    return (
        <Suspense fallback={<div>Cargando...</div>}>
            <SerialsPageContent />
        </Suspense>
    )
}
