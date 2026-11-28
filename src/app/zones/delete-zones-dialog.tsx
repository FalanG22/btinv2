
"use client";

import { useState, useMemo, useTransition } from "react";
import type { Zone, User as AppUser } from "@/lib/data";
import { useUser, useDoc, useFirestore, useMemoFirebase } from "@/auth";
import { useToast } from "@/hooks/use-toast";
import { deleteZones } from "@/lib/actions";
import { doc } from "@/auth";


import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Combobox } from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Trash, Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";

type DeleteZonesDialogProps = {
  zones: Zone[];
};

export function DeleteZonesDialog({ zones }: DeleteZonesDialogProps) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isAlertOpen, setAlertOpen] = useState(false);
  const [fromZone, setFromZone] = useState<string | undefined>(undefined);
  const [toZone, setToZone] = useState<string | undefined>(undefined);
  const [deleteAll, setDeleteAll] = useState(false);
  const { user } = useUser();
  const { toast } = useToast();

  const userProfileRef = useMemoFirebase(() => (user ? doc(useFirestore(), "users", user.uid) : null), [user]);
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  const zoneOptions = useMemo(() => {
    return zones
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map(z => ({ label: z.name, value: z.id }));
  }, [zones]);
  
  const fromOptions = useMemo(() => {
    if (!toZone) return zoneOptions;
    const toIndex = zoneOptions.findIndex(z => z.value === toZone);
    return zoneOptions.slice(0, toIndex + 1);
  }, [zoneOptions, toZone]);

  const toOptions = useMemo(() => {
    if (!fromZone) return zoneOptions;
    const fromIndex = zoneOptions.findIndex(z => z.value === fromZone);
    return zoneOptions.slice(fromIndex);
  }, [zoneOptions, fromZone]);

  const selectedZonesCount = useMemo(() => {
    if (deleteAll) return zones.length;
    if (!fromZone || !toZone) return 0;
    const fromIndex = zoneOptions.findIndex(z => z.value === fromZone);
    const toIndex = zoneOptions.findIndex(z => z.value === toZone);
    if (fromIndex === -1 || toIndex === -1) return 0;
    return toIndex - fromIndex + 1;
  }, [fromZone, toZone, deleteAll, zoneOptions, zones.length]);

  const resetState = () => {
    setFromZone(undefined);
    setToZone(undefined);
    setDeleteAll(false);
    setOpen(false);
    setAlertOpen(false);
  };

  const handleDelete = () => {
    if (!user || !userProfile?.company) {
      toast({ title: "Error de autenticación", description: "No se pudo determinar el usuario o la empresa.", variant: "destructive" });
      return;
    }

    startTransition(async () => {
      const result = await deleteZones(
        user.uid,
        { all: deleteAll, from: fromZone, to: toZone },
        userProfile.company
      );

      if (result.error) {
        toast({ title: "Error al eliminar", description: result.error, variant: "destructive" });
      } else {
        toast({ title: "Éxito", description: result.success });
        resetState();
      }
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button size="sm" variant="destructive" className="gap-1" disabled={zones.length === 0}>
            <Trash className="h-3.5 w-3.5" />
            Eliminar Zonas
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Eliminar Zonas Masivamente</DialogTitle>
            <DialogDescription>
              Selecciona un rango de zonas o elimina todas las zonas existentes. Esta acción no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-6 py-4">
            <div className="flex items-center space-x-2">
              <Switch id="delete-all" checked={deleteAll} onCheckedChange={setDeleteAll} />
              <Label htmlFor="delete-all" className="text-base font-medium">Eliminar todas las zonas</Label>
            </div>

            {!deleteAll && (
                <div className="grid gap-4 border-t pt-4">
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="from-zone" className="text-right">
                        Desde
                        </Label>
                        <div className="col-span-3">
                        <Combobox
                            value={fromZone}
                            onChange={setFromZone}
                            options={fromOptions}
                            placeholder="Seleccionar zona inicial"
                            searchPlaceholder="Buscar zona..."
                            emptyText="No se encontraron zonas."
                        />
                        </div>
                    </div>
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="to-zone" className="text-right">
                        Hasta
                        </Label>
                        <div className="col-span-3">
                        <Combobox
                            value={toZone}
                            onChange={setToZone}
                            options={toOptions}
                            placeholder="Seleccionar zona final"
                            searchPlaceholder="Buscar zona..."
                            emptyText="No se encontraron zonas."
                            disabled={!fromZone}
                        />
                        </div>
                    </div>
                </div>
            )}
             {selectedZonesCount > 0 && (
             <div className="text-center pt-2">
                <div className="text-sm text-muted-foreground">
                    Se eliminarán <Badge variant="destructive">{selectedZonesCount}</Badge> zonas.
                </div>
             </div>
          )}
          </div>
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={() => setAlertOpen(true)}
              disabled={selectedZonesCount <= 0 || isPending}
            >
              {isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash className="mr-2 h-4 w-4" />
              )}
              Eliminar {selectedZonesCount > 0 ? selectedZonesCount : ''} Zonas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={isAlertOpen} onOpenChange={setAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción es irreversible. Se eliminarán permanentemente <strong>{selectedZonesCount}</strong> zonas.
              Los escaneos asociados a estas zonas podrían quedar huérfanos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={handleDelete}
              disabled={isPending}
            >
              {isPending ? "Eliminando..." : "Sí, eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
