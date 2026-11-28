
"use client";

import { useTransition, useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { refreshProductsInLocalStorage, refreshZonesInLocalStorage } from "@/lib/actions";
import { Loader2, RefreshCw } from "lucide-react";
import { saveProducts, saveZones, clearProducts } from "@/lib/idb";
import { useUser, useDoc, useFirestore, useMemoFirebase } from "@/auth";
import { format, formatDistanceToNow } from "date-fns";
import { es } from 'date-fns/locale';
import { usePersistentState } from "@/hooks/use-persistent-state";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { Product, User as AppUser } from "@/lib/data";
import { doc } from "@/auth";

const LAST_UPDATE_KEY = 'lastMasterUpdateTimestamp';

export function RefreshProductsButton() {
  const [isPending, startTransition] = useTransition();
  const [progress, setProgress] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const { toast } = useToast();
  const { user } = useUser();
  const [lastUpdate, setLastUpdate] = usePersistentState<string | null>(LAST_UPDATE_KEY, null);
  const [isClient, setIsClient] = useState(false);

  const firestore = useFirestore();
  const userProfileRef = useMemoFirebase(() => (user ? doc(firestore, "users", user.uid) : null), [user, firestore]);
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    setIsClient(true);
  }, []);
  
  const handleRefresh = () => {
    if (!user || !userProfile?.company) {
      toast({ title: "Error", description: "Debes iniciar sesión y tener una empresa asignada para actualizar.", variant: "destructive" });
      return;
    }
    const companyId = userProfile.company;

    startTransition(async () => {
      let currentProgress = 0;
      let accumulatedProducts = 0;
      
      // --- Step 1: Sync Zones (Quick operation) ---
      try {
        const zonesResult = await refreshZonesInLocalStorage(companyId);
        if (zonesResult.error || !zonesResult.data) {
          toast({ variant: "destructive", title: "Error al actualizar zonas", description: zonesResult.error || "No se recibieron datos." });
          return;
        }
        await saveZones(zonesResult.data as any);
        currentProgress = 10;
        setProgress(currentProgress);
      } catch (e: any) {
        toast({ variant: "destructive", title: "Error al guardar zonas", description: e.message });
        return;
      }

      // --- Step 2: Clear old products and start batch fetching ---
      try {
        await clearProducts();
        let totalProducts = 0;
        // Se pide el lote siguiente mientras se guarda el actual en IndexedDB.
        let pending = refreshProductsInLocalStorage();

        while (true) {
          const result = await pending;

          if (result.error || !result.data) {
            throw new Error(result.error || "No se recibieron datos de productos en un lote.");
          }

          if (totalProducts === 0) {
            totalProducts = result.totalProducts;
            setTotalCount(totalProducts);
          }

          if (result.data.length === 0 || !result.lastDocId) break;

          pending = refreshProductsInLocalStorage(result.lastDocId);
          await saveProducts(result.data as Product[]);
          accumulatedProducts += result.data.length;

          setProcessedCount(accumulatedProducts);
          currentProgress = 10 + Math.min(1, accumulatedProducts / Math.max(totalProducts, 1)) * 90;
          setProgress(currentProgress);
        }

        const now = new Date().toISOString();
        setLastUpdate(now);
        toast({
            title: "Actualización Completa",
            description: `${totalProducts.toLocaleString('es')} registros del maestro sincronizados.`,
        });

      } catch (e: any) {
        console.error("Failed during products sync:", e);
        toast({
            variant: "destructive",
            title: "Error en Sincronización de Productos",
            description: e.message,
        });
      } finally {
        setTimeout(() => {
            setProgress(0);
            setProcessedCount(0);
            setTotalCount(0);
        }, 1500);
      }
    });
  };
  
  const lastUpdateLabel = useMemo(() => {
      if (!isClient || !lastUpdate) return null;
      try {
          const date = new Date(lastUpdate);
          const distance = formatDistanceToNow(date, { addSuffix: true, locale: es });
          return `(Actualizado ${distance})`;
      } catch {
          return null;
      }
  }, [isClient, lastUpdate]);

  return (
    <Button
      onClick={handleRefresh}
      disabled={isPending || !userProfile}
      className={cn(
        "bg-green-600 hover:bg-green-700 text-white flex flex-col h-auto py-2 px-4 leading-tight relative overflow-hidden transition-all duration-300",
        isPending && "w-48"
      )}
    >
      {isPending && (
        <>
          <Progress value={progress} className="absolute inset-0 w-full h-full rounded-none" />
          <div className="z-10 flex flex-col items-center justify-center text-white font-bold text-sm mix-blend-hard-light w-full">
             <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Actualizando...</span>
             </div>
             {totalCount > 0 && (
                <span className="text-xs font-normal">{`${processedCount.toLocaleString('es')} / ${totalCount.toLocaleString('es')}`}</span>
             )}
          </div>
        </>
      )}
      
      <div className={cn("flex flex-col items-center transition-opacity duration-300", isPending && "opacity-0 h-0")}>
        <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4" />
            <span>Actualizar Maestro</span>
        </div>
       {lastUpdateLabel && (
          <span className="text-xs opacity-80 font-normal mt-1">
            {lastUpdateLabel}
          </span>
      )}
      </div>
    </Button>
  );
}
