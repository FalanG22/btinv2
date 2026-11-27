
"use client";

import { useTransition } from "react";
import { deleteAllProducts } from "@/lib/actions";
import { useToast } from "@/hooks/use-toast";
import { useUser } from "@/auth";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Trash } from "lucide-react";

export function DeleteAllSeriesButton({ disabled }: { disabled: boolean }) {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user } = useUser();

  const handleDelete = () => {
     if (!user) {
        toast({ title: "Error", description: "Debes iniciar sesión para eliminar.", variant: "destructive" });
        return;
    }
    startTransition(async () => {
      const result = await deleteAllProducts('serie', user.uid);
      if (result.error) {
        toast({ title: "Error", description: result.error, variant: "destructive" });
      } else {
        toast({ title: "Éxito", description: result.success });
      }
    });
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="destructive" className="gap-1" disabled={disabled || isPending}>
          <Trash className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Eliminar Series</span>
          <span className="inline sm:hidden">Borrar</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
          <AlertDialogDescription>
            Esta acción no se puede deshacer. Se eliminarán permanentemente todos los artículos de tipo Serie del maestro.
            No podrás escanear ninguna serie hasta que importes una nueva lista.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={isPending}
            className="bg-destructive hover:bg-destructive/90"
          >
            {isPending ? "Eliminando..." : "Sí, eliminar todo"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
