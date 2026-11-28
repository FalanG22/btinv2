
"use client";

import { useTransition, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { syncAuthToMySQL, syncAllCompanyUsers } from "@/lib/actions";
import { Loader2, RefreshCw, Users } from "lucide-react";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";


export function SyncUserButton() {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user } = useUser();
  const [isAdmin, setIsAdmin] = useState(false);

  const userProfileRef = useMemoFirebase(() => (user ? doc(useFirestore(), "users", user.uid) : null), [user]);
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (userProfile?.role === 'admin') {
      setIsAdmin(true);
    } else {
      setIsAdmin(false);
    }
  }, [userProfile]);


  const handleSync = () => {
    if (!user || !userProfile) {
      toast({ title: "Error", description: "Debes iniciar sesión para sincronizar.", variant: "destructive" });
      return;
    }

    startTransition(async () => {
      let result;
      if (isAdmin) {
        toast({ title: "Sincronizando...", description: "Buscando nuevos usuarios de Firebase para sincronizar con MySQL." });
        result = await syncAllCompanyUsers(user.uid, userProfile.company);
      } else {
        toast({ title: "Sincronizando...", description: "Enviando tu perfil de usuario a la base de datos MySQL." });
        result = await syncAuthToMySQL({
          uid: user.uid,
          email: user.email,
          name: user.displayName
        }, user.uid);
      }

      if (result.error) {
        toast({
          variant: "destructive",
          title: "Error de Sincronización",
          description: result.error,
          duration: 9000,
        });
      } else {
        toast({
          title: "Sincronización Exitosa",
          description: result.success,
          className: "bg-green-600 text-white",
          duration: 9000,
        });
      }
    });
  };

  return (
    <Button
      onClick={handleSync}
      disabled={isPending || !user}
      variant="outline"
    >
      {isPending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        isAdmin ? <Users className="mr-2 h-4 w-4" /> : <RefreshCw className="mr-2 h-4 w-4" />
      )}
      {isAdmin ? 'Sincronizar Usuarios de Empresa' : 'Sincronizar Mi Usuario'}
    </Button>
  );
}
