
"use client";

import { useState, useMemo, useEffect } from "react";
import { format } from "date-fns";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Clock, CheckCircle2, ScanLine, Hash, Eye, Edit, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { SessionDetailRows, type SessionDetailSource } from "@/components/session-detail-rows";

export type ScanDetail = {
    code: string;
    quantity: number;
};

export type UnifiedSession = {
    id: string;
    zoneName: string;
    zoneId: string;
    countNumber: number;
    type: 'ean' | 'serie';
    itemCount: number;
    lastScanDate: Date;
    status: 'synced' | 'pending';
    details?: ScanDetail[];
    /** Sesiones sincronizadas: el detalle se pide al abrir el diálogo. */
    detailSource?: SessionDetailSource;
};

type MyHistoryTableProps = {
    data: UnifiedSession[];
    isLoading: boolean;
    onDeletePending: (sessionId: string) => void;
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

export function MyHistoryTable({ data, isLoading, onDeletePending }: MyHistoryTableProps) {
    const [searchTerm, setSearchTerm] = useState("");
    const [isClient, setIsClient] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const router = useRouter();
    const { toast } = useToast();
    const isMobile = useIsMobile();
    
    useEffect(() => {
        setIsClient(true);
    }, []);

    const handleResumeSession = (session: UnifiedSession) => {
        const path = session.type === 'ean' ? '/ean' : '/serials';
        const params = new URLSearchParams({
            zoneId: session.zoneId,
            count: session.countNumber.toString(),
            resume: "true"
        });
        router.push(`${path}?${params.toString()}`);
    };
    
    const handleDeletePendingSession = (session: UnifiedSession) => {
        const keyPrefix = session.type === 'ean' ? 'stagedScans' : 'stagedSerials';
        const key = `${keyPrefix}_${session.zoneId}_${session.countNumber}`;
        
        localStorage.removeItem(key);
        onDeletePending(session.id); // Notify parent to update the state
        toast({
            title: "Sesión Pendiente Eliminada",
            description: "Los datos guardados localmente para esta sesión han sido eliminados.",
        });
    }

    const filteredData = useMemo(() => {
        const lowercasedFilter = searchTerm.toLowerCase();
        return data.filter((item) =>
            item.zoneName?.toLowerCase().includes(lowercasedFilter)
        );
    }, [data, searchTerm]);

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

    const TableSkeleton = () => (
        Array.from({ length: 5 }).map((_, index) => (
            <TableRow key={`skeleton-${index}`}>
                <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                <TableCell><Skeleton className="h-6 w-24 rounded-full" /></TableCell>
                <TableCell><Skeleton className="h-8 w-24" /></TableCell>
            </TableRow>
        ))
    );

    return (
        <Card>
            <CardHeader>
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                    <div>
                        <CardTitle>Historial de Sesiones</CardTitle>
                        <CardDescription>Un registro de todas tus sesiones de escaneo.</CardDescription>
                    </div>
                    <div className="relative w-full sm:max-w-xs">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            type="search"
                            placeholder="Buscar por zona..."
                            className="pl-8 sm:w-full"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                </div>
            </CardHeader>
            <CardContent className="p-0 sm:p-6">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Zona</TableHead>
                            <TableHead className="hidden sm:table-cell">Tipo</TableHead>
                            <TableHead className="hidden sm:table-cell">Conteo</TableHead>
                            <TableHead className="text-center hidden sm:table-cell">Artículos</TableHead>
                            <TableHead className="hidden md:table-cell">Último Escaneo</TableHead>
                            <TableHead className={cn(isMobile && "hidden")}></TableHead>
                            <TableHead className="text-right">
                                {isMobile ? <span className="sr-only">Acciones</span> : "Acciones"}
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading ? (
                            <TableSkeleton />
                        ) : paginatedData.length > 0 ? (
                            paginatedData.map((session) => (
                                <TableRow key={session.id}>
                                    <TableCell className="p-4 sm:p-2">
                                        <div className="font-medium">{session.zoneName}</div>
                                        {isMobile && (
                                            <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
                                                <Badge className={cn("pointer-events-none", getCountBadgeColor(session.countNumber))}>
                                                  Conteo {session.countNumber}
                                                </Badge>
                                                 {session.type === 'ean' ? (
                                                    <Badge variant="outline" className="gap-1.5 pl-1.5 pr-2 text-blue-800 bg-blue-100 border-blue-200">
                                                        <ScanLine className="h-3 w-3" /> EAN
                                                    </Badge>
                                                 ) : (
                                                    <Badge variant="outline" className="gap-1.5 pl-1.5 pr-2 text-violet-800 bg-violet-100 border-violet-200">
                                                        <Hash className="h-3 w-3" /> Serie
                                                    </Badge>
                                                 )}
                                                <span className="font-medium">{session.itemCount} art.</span>
                                            </div>
                                        )}
                                    </TableCell>
                                    <TableCell className="hidden sm:table-cell">
                                         {session.type === 'ean' ? (
                                            <Badge variant="outline" className="gap-1.5 pl-2 pr-3 text-blue-800 bg-blue-100 border-blue-200">
                                                <ScanLine className="h-3.5 w-3.5" /> EAN
                                            </Badge>
                                         ) : (
                                            <Badge variant="outline" className="gap-1.5 pl-2 pr-3 text-violet-800 bg-violet-100 border-violet-200">
                                                <Hash className="h-3.5 w-3.5" /> Serie
                                            </Badge>
                                         )}
                                    </TableCell>
                                    <TableCell className="hidden sm:table-cell">
                                        <Badge className={cn(getCountBadgeColor(session.countNumber))}>
                                          Conteo {session.countNumber}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-center font-medium hidden sm:table-cell">{session.itemCount}</TableCell>
                                    <TableCell className="hidden md:table-cell">
                                        {isClient ? format(session.lastScanDate, "d MMM, yyyy HH:mm") : '...'}
                                    </TableCell>
                                    <TableCell className={cn("p-2 sm:p-4", isMobile ? "w-px" : "hidden sm:table-cell")}>
                                        {session.status === 'synced' ? (
                                             <Badge variant="secondary" className="gap-1.5 pl-2 pr-3 bg-green-100 text-green-800 border-green-200">
                                                <CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> {!isMobile && "Sincronizado"}
                                            </Badge>
                                        ) : (
                                            <Badge variant="destructive" className="gap-1.5 pl-2 pr-3 bg-orange-100 text-orange-800 border-orange-200">
                                                <Clock className="h-3.5 w-3.5 text-orange-600" /> {!isMobile && "Pendiente"}
                                            </Badge>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right p-4 sm:p-2">
                                        {session.status === 'synced' ? (
                                             <Dialog>
                                                <DialogTrigger asChild>
                                                    <Button variant="outline" size={isMobile ? "icon" : "sm"} className="gap-2">
                                                        <Eye className="h-4 w-4" />
                                                        {!isMobile && 'Ver'}
                                                    </Button>
                                                </DialogTrigger>
                                                <DialogContent className="max-w-md">
                                                    <DialogHeader>
                                                        <DialogTitle>Detalle de Sesión</DialogTitle>
                                                        <DialogDescription>{`Artículos escaneados en ${session.zoneName} - Conteo ${session.countNumber}`}</DialogDescription>
                                                    </DialogHeader>
                                                    <div className="max-h-80 overflow-y-auto">
                                                        <Table>
                                                            <TableHeader>
                                                                <TableRow>
                                                                    <TableHead>{session.type === 'ean' ? 'EAN' : 'Serie'}</TableHead>
                                                                    {session.type === 'ean' && <TableHead className="text-right">Cantidad</TableHead>}
                                                                </TableRow>
                                                            </TableHeader>
                                                            <TableBody>
                                                                <SessionDetailRows type={session.type} details={session.details} source={session.detailSource} />
                                                            </TableBody>
                                                        </Table>
                                                    </div>
                                                </DialogContent>
                                            </Dialog>
                                        ) : (
                                            <>
                                                <Button size={isMobile ? "icon" : "sm"} onClick={() => handleResumeSession(session)} className="gap-2">
                                                    <Edit className="h-4 w-4" />
                                                     {!isMobile && 'Continuar'}
                                                </Button>
                                                 <AlertDialog>
                                                    <AlertDialogTrigger asChild>
                                                        <Button variant="destructive" size="icon" className="ml-2">
                                                            <Trash2 className="h-4 w-4" />
                                                            <span className="sr-only">Eliminar Sesión Pendiente</span>
                                                        </Button>
                                                    </AlertDialogTrigger>
                                                    <AlertDialogContent>
                                                        <AlertDialogHeader>
                                                            <AlertDialogTitle>¿Confirmar Eliminación?</AlertDialogTitle>
                                                            <AlertDialogDescription>
                                                                Esta acción eliminará los datos de esta sesión pendiente que están guardados en tu dispositivo. No se puede deshacer.
                                                            </AlertDialogDescription>
                                                        </AlertDialogHeader>
                                                        <AlertDialogFooter>
                                                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                                            <AlertDialogAction
                                                                className="bg-destructive hover:bg-destructive/90"
                                                                onClick={() => handleDeletePendingSession(session)}
                                                            >
                                                                Sí, eliminar
                                                            </AlertDialogAction>
                                                        </AlertDialogFooter>
                                                    </AlertDialogContent>
                                                </AlertDialog>
                                            </>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))
                        ) : (
                            <TableRow>
                                <TableCell colSpan={isMobile ? 3 : 8} className="h-24 text-center">
                                    {searchTerm ? `No se encontraron sesiones para "${searchTerm}".` : "No tienes sesiones en tu historial."}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </CardContent>
             {totalPages > 1 && (
                <CardFooter className="flex items-center justify-between pt-6 border-t px-6">
                    <div className="text-xs text-muted-foreground">
                        Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong> ({filteredData.length} sesiones)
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
