
"use client";

import { useTransition, useState, useMemo, useEffect } from "react";
import { deleteCompanySession } from "@/lib/actions";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { MoreHorizontal, Trash2, Search, Eye, ScanLine, Hash, Settings } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useUser } from "@/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SessionDetailRows, type SessionDetailSource } from "@/components/session-detail-rows";

export type ScanDetail = {
  code: string;
  quantity: number;
  description?: string;
  sku?: string;
};

export type UnifiedCompanySession = {
    id: string;
    type: 'ean' | 'serie';
    userName: string;
    zoneName: string;
    countNumber: number;
    lastScanDate: Date;
    itemCount: number; // Total items (sum of quantities for EAN, count of serials for Series)
    articleTypes: number; // Unique EANs or unique Serials
    details?: ScanDetail[];
    /** Para pedir el detalle al abrir el diálogo (el listado llega sin detalle). */
    detailSource?: SessionDetailSource;
};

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

export function CompanySessionsTable({ data, isLoading }: { data: UnifiedCompanySession[], isLoading: boolean }) {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);
  const { user } = useUser();
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  
  useEffect(() => {
    setIsClient(true);
  }, []);

  const sortedData = useMemo(() => 
    data.slice().sort((a, b) => b.lastScanDate.getTime() - a.lastScanDate.getTime()), 
  [data]);


  const filteredData = useMemo(() => {
    const lowercasedFilter = searchTerm.toLowerCase();
    return sortedData.filter(item => 
        item.userName.toLowerCase().includes(lowercasedFilter) ||
        item.zoneName.toLowerCase().includes(lowercasedFilter)
    );
  }, [sortedData, searchTerm]);

  const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);

  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    const end = start + ITEMS_PER_PAGE;
    return filteredData.slice(start, end);
  }, [filteredData, currentPage]);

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

  const handleDelete = (session: UnifiedCompanySession) => {
    if (!user) {
        toast({ title: "Error de autenticación", description: "Debes iniciar sesión para eliminar.", variant: "destructive" });
        return;
    }
    startTransition(async () => {
        const result = await deleteCompanySession(session.id, session.type, user.uid);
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
            <TableCell><Skeleton className="h-5 w-24" /></TableCell>
            <TableCell><Skeleton className="h-6 w-16 rounded-full" /></TableCell>
            <TableCell><Skeleton className="h-6 w-10 rounded-full" /></TableCell>
            <TableCell><Skeleton className="h-5 w-20" /></TableCell>
            <TableCell><Skeleton className="h-5 w-28" /></TableCell>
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
              <CardTitle>Sesiones de Escaneo</CardTitle>
              <CardDescription>Un listado de todas las sesiones de escaneo de EAN y Series de la empresa.</CardDescription>
            </div>
             <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    type="search"
                    placeholder="Buscar por usuario o zona..."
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
                <TableHead>Usuario</TableHead>
                <TableHead>Zona</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="text-center">Conteo</TableHead>
                <TableHead className="hidden sm:table-cell">Total Escaneos</TableHead>
                <TableHead className="hidden lg:table-cell">Fecha de Sincronización</TableHead>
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
                paginatedData.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium text-xs">{item.userName}</TableCell>
                    <TableCell className="text-xs">{item.zoneName}</TableCell>
                    <TableCell>
                      {item.type === 'ean' ? (
                        <Badge variant="outline" className="gap-1.5 pl-2 pr-3 text-blue-800 bg-blue-100 border-blue-200">
                            <ScanLine className="h-3.5 w-3.5" /> EAN
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="gap-1.5 pl-2 pr-3 text-violet-800 bg-violet-100 border-violet-200">
                            <Hash className="h-3.5 w-3.5" /> Serie
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge className={cn(getCountBadgeColor(item.countNumber))}>C{item.countNumber}</Badge>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                        <Badge variant="secondary">{item.itemCount}</Badge> ({item.articleTypes} art.)
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-xs">
                      {isClient && item.lastScanDate ? format(item.lastScanDate, "d MMM, yyyy HH:mm") : '...'}
                    </TableCell>
                    <TableCell>
                      <AlertDialog>
                        <Dialog>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button aria-haspopup="true" size="icon" variant="ghost">
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Menú</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel>Acciones</DropdownMenuLabel>
                                <DialogTrigger asChild>
                                    <DropdownMenuItem>
                                        <Eye className="mr-2 h-4 w-4" />
                                        Ver Detalles
                                    </DropdownMenuItem>
                                </DialogTrigger>
                              <AlertDialogTrigger asChild>
                                <DropdownMenuItem className="text-destructive">
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Eliminar Sesión
                                </DropdownMenuItem>
                              </AlertDialogTrigger>
                            </DropdownMenuContent>
                          </DropdownMenu>

                          <DialogContent className="max-w-md">
                            <DialogHeader>
                                <DialogTitle>Detalles de la Sesión</DialogTitle>
                                <DialogDescription>
                                    {`Usuario: ${item.userName} | Zona: ${item.zoneName} (C${item.countNumber})`}
                                </DialogDescription>
                            </DialogHeader>
                            <div className="max-h-[60vh] overflow-y-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>{item.type === 'ean' ? 'EAN' : 'Serie'}</TableHead>
                                            {item.type === 'ean' && <TableHead className="text-right">Cantidad</TableHead>}
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        <SessionDetailRows type={item.type} details={item.details} source={item.detailSource} codeClassName="font-medium" />
                                    </TableBody>
                                </Table>
                            </div>
                          </DialogContent>
                        </Dialog>

                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Esta acción no se puede deshacer. Esto eliminará permanentemente la sesión de escaneo de <strong>{item.userName}</strong> en la zona <strong>{item.zoneName}</strong> (Conteo {item.countNumber}).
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
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center">
                    {searchTerm ? "No se encontraron sesiones con ese criterio." : "No se encontraron sesiones."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
         {totalPages > 1 && (
            <CardFooter className="flex items-center justify-between pt-6">
                <div className="text-xs text-muted-foreground">
                    Mostrando <strong>{paginatedData.length}</strong> de <strong>{filteredData.length}</strong> sesiones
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
