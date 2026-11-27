
"use client";

import { useState, useEffect, useTransition, useCallback } from "react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { deleteSingleSerialScan, getSerialScansPage } from "@/lib/actions";
import { useServerPage } from "@/hooks/use-server-page";
import { useUser } from "@/auth";

import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, MoreHorizontal, Trash2, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// This defines the structure of the "flattened" data for the table
export type FlatSerialScan = {
    id: string;
    serial: string;
    sku: string;
    description: string;
    countNumber: 1 | 2 | 3;
    zoneName: string;
    userName: string;
    userCompany: string;
    scannedAt: any; // ISO String from server
};

type SerialsHistoryTableProps = {
    company: string;
};

const ITEMS_PER_PAGE = 15;

const getCountBadgeColor = (countNumber: number) => {
  switch (countNumber) {
    case 1:
      return "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900 dark:text-blue-200 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900";
    case 2:
      return "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-900 dark:text-violet-200 dark:border-violet-700 hover:bg-violet-100 dark:hover:bg-violet-900";
    case 3:
      return "bg-green-100 text-green-800 border-green-200 dark:bg-green-900 dark:text-green-200 dark:border-green-700 hover:bg-green-100 dark:hover:bg-green-900";
    default:
      return "bg-gray-100 text-gray-800 border-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700";
  }
};


export function SerialsHistoryTable({ company }: SerialsHistoryTableProps) {
  const [isClient, setIsClient] = useState(false);
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user } = useUser();

  useEffect(() => {
    setIsClient(true);
  }, []);

  // Paginación y búsqueda en el servidor: solo viaja la página visible.
  const fetchPage = useCallback(
    (q: { page: number; pageSize: number; search: string }) => getSerialScansPage(company, q),
    [company],
  );
  const { rows: paginatedData, total, page: currentPage, setPage: setCurrentPage, totalPages, search: searchTerm, setSearch: setSearchTerm, debouncedSearch, isLoading, error, reload } =
    useServerPage<FlatSerialScan>(fetchPage, { pageSize: ITEMS_PER_PAGE });

  const handlePreviousPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  const handleNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  };
  
  const handleDelete = (item: FlatSerialScan) => {
    if (!user) {
        toast({ title: "Error", description: "Debes iniciar sesión para eliminar.", variant: "destructive" });
        return;
    }
    
    // Al presionar eliminar, se llama a la server action `deleteSingleSerialScan`.
    // Esta acción envía una petición DELETE al endpoint del agente:
    // `/api/scans/series/:serialNumber`
    // El cuerpo de la petición incluye: { countNumber, userId, zoneName }
    // para asegurar que se elimina el registro correcto.
    startTransition(async () => {
        const result = await deleteSingleSerialScan(item.serial, item.countNumber, user.uid, item.zoneName);
        if (result.error) {
            toast({ title: "Error al eliminar", description: result.error, variant: "destructive" });
        } else {
            toast({ title: "Éxito", description: result.success });
            reload();
        }
    });
  };

  const TableSkeleton = () => (
     Array.from({ length: 8 }).map((_, index) => (
        <TableRow key={`skeleton-${index}`}>
            <TableCell><Skeleton className="h-5 w-32" /></TableCell>
            <TableCell><Skeleton className="h-5 w-40" /></TableCell>
            <TableCell><Skeleton className="h-5 w-20" /></TableCell>
            <TableCell><Skeleton className="h-6 w-12 rounded-full" /></TableCell>
            <TableCell><Skeleton className="h-5 w-24" /></TableCell>
            <TableCell><Skeleton className="h-5 w-28" /></TableCell>
            <TableCell><Skeleton className="h-8 w-8" /></TableCell>
        </TableRow>
     ))
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
          <div>
            <CardTitle>Historial de Escaneos</CardTitle>
            <CardDescription>Un registro de cada evento de escaneo de series.</CardDescription>
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
                type="search"
                placeholder="Buscar por serie, descripción..."
                className="pl-8 sm:w-full"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Serie / SKU</TableHead>
              <TableHead className="hidden md:table-cell">Descripción</TableHead>
              <TableHead className="hidden md:table-cell">Zona</TableHead>
              <TableHead>Conteo</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead className="hidden sm:table-cell">Fecha de Escaneo</TableHead>
              <TableHead className="text-center">
                <div className="flex items-center justify-center gap-2">
                    <Settings className="h-4 w-4" />
                    <span className="sr-only">Acciones</span>
                </div>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && paginatedData.length === 0 ? (
                <TableSkeleton />
            ) : error ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-destructive">{error}</TableCell>
                </TableRow>
            ) : total === 0 && !debouncedSearch ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center">
                    No se encontraron escaneos de series.
                  </TableCell>
                </TableRow>
            ) : paginatedData.length > 0 ? (
              paginatedData.map((item) => {
                const scanDate = new Date(item.scannedAt);
                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="font-medium">{item.serial}</div>
                      <div className="text-xs text-muted-foreground">{item.sku}</div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{item.description}</TableCell>
                    <TableCell className="hidden md:table-cell">{item.zoneName}</TableCell>
                    <TableCell>
                        <Badge className={cn(getCountBadgeColor(item.countNumber))}>
                            C{item.countNumber}
                        </Badge>
                    </TableCell>
                    <TableCell>
                        <div className="flex flex-col">
                           <span className="font-medium text-xs">{item.userName}</span>
                           <span className="text-xs text-muted-foreground">{item.userCompany}</span>
                       </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {isClient && !isNaN(scanDate.getTime()) ? format(scanDate, "d MMM, yyyy HH:mm") : '...'}
                    </TableCell>
                    <TableCell>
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
                              <AlertDialogTrigger asChild>
                                <DropdownMenuItem className="text-destructive">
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
                                    Esta acción no se puede deshacer. Esto eliminará permanentemente este registro de escaneo para la serie <strong>{item.serial}</strong> en el conteo <strong>{item.countNumber}</strong>.
                                </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => handleDelete(item)}
                                    disabled={isPending}
                                    className="bg-destructive hover:bg-destructive/90"
                                >
                                    {isPending ? "Eliminando..." : "Sí, eliminar"}
                                </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </TableCell>
                  </TableRow>
                )
              })
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  No se encontraron resultados para "{searchTerm}".
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
       {totalPages > 1 && (
            <CardFooter className="flex items-center justify-between pt-6">
                <div className="text-xs text-muted-foreground">
                    Mostrando <strong>{paginatedData.length}</strong> de <strong>{total.toLocaleString("es")}</strong> escaneos
                </div>
                <div className="flex items-center gap-2">
                    <Button
                    variant="outline"
                    size="sm"
                    onClick={handlePreviousPage}
                    disabled={currentPage === 1}
                    >
                    Anterior
                    </Button>
                     <span className="text-sm font-medium">
                        {currentPage} / {totalPages}
                    </span>
                    <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNextPage}
                    disabled={currentPage === totalPages}
                    >
                    Siguiente
                    </Button>
                </div>
            </CardFooter>
        )}
    </Card>
  );
}
