
"use client";

import { useState, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { ZonesTable } from "./zones-table";
import { ZoneBuilderDialog } from "./zone-builder-dialog";
import { PrintZonesDialog } from "./print-zones-dialog";
import { DeleteZonesDialog } from "./delete-zones-dialog";
import type { Zone, User as AppUser } from "@/lib/data";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import { getZones } from "@/lib/actions";

export default function ZonesPage() {
  const { user: initiatorUser } = useUser();
  const [zones, setZones] = useState<Zone[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const userProfileRef = useMemoFirebase(() => initiatorUser ? doc(useFirestore(), 'users', initiatorUser.uid) : null, [initiatorUser]);
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (userProfile?.company) {
      setIsLoading(true);
      getZones(userProfile.company)
        .then(data => {
          setZones(data);
          setIsLoading(false);
        })
        .catch(err => {
          console.error("Error fetching zones:", err);
          setIsLoading(false);
        });
    }
  }, [userProfile]);


  return (
    <div className="grid flex-1 items-start gap-4 lg:gap-8">
      <PageHeader
        title="Gestión de Zonas"
        description="Crea y gestiona las zonas logísticas de tu empresa."
      >
        <div className="flex items-center gap-2">
            <ZoneBuilderDialog />
            <PrintZonesDialog zones={zones || []} />
            <DeleteZonesDialog zones={zones || []} />
        </div>
      </PageHeader>
      
      <ZonesTable data={zones || []} isLoading={isLoading} />
    </div>
  );
}
