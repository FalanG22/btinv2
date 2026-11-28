
"use client";

import { useTransition } from "react";
import type { User } from "@/lib/data";
import { useToast } from "@/hooks/use-toast";
import { deleteUser } from "@/lib/actions";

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
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { UserDialog } from "./user-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/auth";
import { cn } from "@/lib/utils";

const companyColors: Record<User["company"], string> = {
    BT: "bg-black text-white hover:bg-gray-800",
    SC: "bg-violet-600 text-white hover:bg-violet-700",
    CM: "bg-yellow-400 text-black hover:bg-yellow-500",
};

export function UsersTable({ data, isLoading }: { data: User[], isLoading: boolean}) {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user: initiatorUser } = useUser();

  const handleDelete = (userId: string, userName: string) => {
    if (!initiatorUser) {
      toast({ title: "Error", description: "Debes iniciar sesión para realizar esta acción.", variant: "destructive" });
      return;
    }
    startTransition(async () => {
      const result = await deleteUser(userId, initiatorUser.uid);
      if (result.error) {
        toast({ title: "Error", description: result.error, variant: "destructive" });
      } else {
        toast({ title: "Éxito", description: `El usuario "${userName}" ha sido eliminado.` });
      }
    });
  };

  const TableSkeleton = () => (
     Array.from({ length: 3 }).map((_, index) => (
        <TableRow key={`skeleton-${index}`}>
            <TableCell><Skeleton className="h-5 w-24" /></TableCell>
            <TableCell><Skeleton className="h-5 w-40" /></TableCell>
            <TableCell><Skeleton className="h-6 w-12" /></TableCell>
            <TableCell><Skeleton className="h-6 w-16 rounded-full" /></TableCell>
            <TableCell><Skeleton className="h-8 w-8" /></TableCell>
        </TableRow>
     ))
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Usuarios</CardTitle>
        <CardDescription>Un listado de todas las cuentas de usuario en el sistema.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Nombre</TableHead>
              <TableHead className="text-xs">Email</TableHead>
              <TableHead className="text-xs">Empresa</TableHead>
              <TableHead className="text-xs">Rol</TableHead>
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
                <TableSkeleton />
            ) : data && data.length > 0 ? (
              data.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium text-xs py-2 px-4">{user.name}</TableCell>
                  <TableCell className="text-xs py-2 px-4">{user.email}</TableCell>
                  <TableCell className="text-xs py-2 px-4">
                    <Badge className={cn("border-transparent", user.company ? companyColors[user.company] : '')}>{user.company}</Badge>
                  </TableCell>
                  <TableCell className="py-2 px-4">
                    <Badge variant={user.role === 'admin' ? 'destructive' : (user.role === 'Etiquetas' ? 'outline' : 'secondary')}>{user.role}</Badge>
                  </TableCell>
                  <TableCell className="py-2 px-4">
                    <AlertDialog>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button aria-haspopup="true" size="icon" variant="ghost">
                            <MoreHorizontal className="h-4 w-4" />
                            <span className="sr-only">Menú</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Acciones</DropdownMenuLabel>
                          <UserDialog user={user}>
                             <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Editar
                            </DropdownMenuItem>
                          </UserDialog>
                          <AlertDialogTrigger asChild>
                            <DropdownMenuItem className="text-destructive" disabled={user.id === initiatorUser?.uid}>
                                <Trash2 className="mr-2 h-4 w-4" />
                                Eliminar
                            </DropdownMenuItem>
                          </AlertDialogTrigger>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Esta acción no se puede deshacer. Esto eliminará permanentemente la cuenta de usuario de "{user.name}".
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => handleDelete(user.id, user.name)}
                            disabled={isPending}
                            className="bg-destructive hover:bg-destructive/90"
                          >
                            Eliminar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center">
                  No se encontraron usuarios.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
