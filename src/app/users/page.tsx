
"use client";

import { useState, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { UserDialog } from "./user-dialog";
import { UsersTable } from "./users-table";
import type { User as AppUser } from "@/lib/data";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import { getUsers } from "@/lib/actions";
import { SyncUserButton } from "./sync-user-button";

export default function UsersPage() {
  const { user: initiatorUser } = useUser();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Usamos useDoc para obtener el perfil del usuario actual y su compañía
  const userProfileRef = useMemoFirebase(() => initiatorUser ? doc(useFirestore(), 'users', initiatorUser.uid) : null, [initiatorUser]);
  const { data: userProfile, isLoading: isProfileLoading } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (userProfile?.company) {
      setIsLoading(true);
      getUsers(userProfile.company)
        .then(data => {
          setUsers(data);
          setIsLoading(false);
        })
        .catch(err => {
          console.error("Error fetching users:", err);
          setIsLoading(false);
        });
    } else if (initiatorUser && !userProfile) {
        // Still loading profile or profile doesn't exist
        setIsLoading(true);
    } else if (!initiatorUser && !isProfileLoading) {
        setIsLoading(false);
    }
  }, [userProfile, initiatorUser, isProfileLoading]);

  return (
    <div className="grid flex-1 items-start gap-4 lg:gap-8">
      <PageHeader
        title="Gestión de Usuarios"
        description="Crear y gestionar cuentas de usuario para tu empresa."
      >
        <div className="flex items-center gap-2">
            <SyncUserButton />
            <UserDialog />
        </div>
      </PageHeader>

      <UsersTable data={users} isLoading={isLoading} />
    </div>
  );
}
