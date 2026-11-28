
"use client";

import { useTransition, useState, useEffect, useMemo } from "react";
import { deleteScanByEan } from "@/lib/actions";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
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
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MoreHorizontal, Trash2, Search, Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useUser } from "@/auth";
import { Skeleton } from "@/components/ui/skeleton";
import type { FlatEanScan } from "./page";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const ITEMS_PER_PAGE = 10;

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


export function ScansTable({ data, isLoading }: { data: FlatEanScan[], isLoading: boolean }) {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);
  const { user } = useUser();
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  
  useEffect(() => {
    setIsClient(true);
  }, []);

  const filteredData = useMemo(() => {
    const lowercasedFilter = searchTerm.toLowerCase();
    return data.filter(item => 
        item.ean.toLowerCase().includes(lowercasedFilter) ||
        item.userName.toLowerCase().includes(lowercasedFilter) ||
        item.zoneName.toLowerCase().includes(lowercasedFilter)
    );
  }, [data, searchTerm]);

  const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);

  const paginatedData = useMemo(() => {
    if (currentPage > totalPages && totalPages > 0) {
        setCurrentPage(1);
    }
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    const end = start + ITEMS_PER_PAGE;
    return filteredData.slice(start, end);
  }, [filteredData, currentPage, totalPages]);

  const handlePreviousPage = () => {
    setCurrentPage((prev) => Math.max(prev - 1, 1));
  };

  const handleNextPage = () => {
    setCurrentPage((prev) => Math.min(prev + 1, totalPages));
  };

  const handleSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(event.target.value);
    setCurrentPage(1);
  };

  const handleDelete = (ean: string) => {
    if (!user) {
        toast({ title: "Error de autenticación", description: "Debes iniciar sesión para eliminar.", variant: "destructive" });
        return;
    }
    startTransition(async () => {
        const result = await deleteScanByEan(ean, user.uid);
        if (result.error) {
            toast({ title: "Error", description: result.error, variant: "destructive" });
        } else {
            toast({ title: "Éxito", description: result.success });
        }
    });
  };

  const TableSkeleton = () => (
     Array.from({ length: 8 }).map((_, index) => (
        <TableRow key={`skeleton-${index}`}>
            <TableCell><Skeleton className="h-5 w-28" /></TableCell>
            <TableCell className="hidden md:table-cell"><Skeleton className="h-5 w-40" /></TableCell>
            <TableCell><Skeleton className="h-6 w-10 rounded-full" /></TableCell>
            <TableCell className="hidden sm:table-cell"><Skeleton className="h-5 w-20" /></TableCell>
            <TableCell className="hidden sm:table-cell"><Skeleton className="h-5 w-20" /></TableCell>
            <TableCell className="hidden lg:table-cell"><Skeleton className="h-5 w-28" /></TableCell>
            <TableCell><Skeleton className="h-8 w-8" /></TableCell>
        </TableRow>
     ))
  );

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
            <div>
              <CardTitle>Historial Detallado</CardTitle>
              <CardDescription>Ver y gestionar todos los artículos EAN escaneados.</CardDescription>
            </div>
             <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    type="search"
                    placeholder="Buscar por EAN, usuario, zona..."
                    className="pl-8 sm:w-full"
                    value={searchTerm}
                    onChange={handleSearchChange}
                />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>EAN / SKU</TableHead>
                <TableHead className="hidden md:table-cell">Descripción</TableHead>
                <TableHead className="text-center">Cantidad</TableHead>
                <TableHead className="hidden sm:table-cell">Zona</TableHead>
                <TableHead className="hidden sm:table-cell text-center">Conteo</TableHead>
                <TableHead className="hidden lg:table-cell">Usuario</TableHead>
                <TableHead className="hidden lg:table-cell">Fecha</TableHead>
                <TableHead className="text-center">
                  <div className="flex items-center justify-center gap-2">
                    <Settings className="h-4 w-4" />
                  </div>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableSkeleton />
              ) : paginatedData.length > 0 ? (
                paginatedData.map((item) => {
                  const syncDate = item.syncDate && typeof (item.syncDate as any).toDate === 'function' 
                    ? (item.syncDate as any).toDate() 
                    : new Date(item.syncDate);

                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium">{item.ean}</div>
                        <div className="text-xs text-muted-foreground">{item.sku}</div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-xs">{item.description}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant="default">{item.quantity}</Badge>
                      </TableCell>
                       <TableCell className="hidden sm:table-cell font-medium">{item.zoneName}</TableCell>
                      <TableCell className="hidden sm:table-cell text-center">
                        <Badge className={cn(getCountBadgeColor(item.countNumber))}>
                          C{item.countNumber}
                        </Badge>
                      </TableCell>
                       <TableCell className="hidden lg:table-cell text-xs">{item.userName}</TableCell>
                      <TableCell className="hidden lg:table-cell text-xs">
                        {isClient && !isNaN(syncDate.getTime()) ? format(syncDate, "d MMM, yyyy HH:mm") : '...'}
                      </TableCell>
                      <TableCell className="text-center">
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
                                  Eliminar Escaneos
                                </DropdownMenuItem>
                              </AlertDialogTrigger>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Esta acción no se puede deshacer. Esto eliminará permanentemente todos los escaneos para el EAN <strong>{item.ean}</strong> en tu empresa.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDelete(item.ean)}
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
                  )
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center">
                    {searchTerm ? "No se encontraron registros con ese criterio." : "No se encontraron escaneos EAN."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
         {totalPages > 1 && (
            <CardFooter className="flex items-center justify-between pt-6">
                <div className="text-xs text-muted-foreground">
                    Mostrando <strong>{paginatedData.length}</strong> de <strong>{filteredData.length}</strong> escaneos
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
    </>
  );
}
