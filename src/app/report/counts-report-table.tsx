
"use client";

import type { CountsReportItem } from "@/lib/actions.d";
import { useState, useMemo, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Search, AlertTriangle, CheckCircle2 } from "lucide-react";

const ITEMS_PER_PAGE = 15;

const StatusCell = ({ item }: { item: CountsReportItem }) => {
    const hasC1 = item.qty_c1 > 0;
    const hasC2 = item.qty_c2 > 0;
    const hasC3 = item.qty_c3 > 0;
    const quantitiesMatch = item.qty_c1 === item.qty_c2;

    if (hasC2 && !hasC1) {
        return (
            <Badge variant="destructive" className="gap-1.5 whitespace-nowrap bg-red-600">
                <AlertTriangle className="h-3.5 w-3.5" />
                Falta Conteo 1
            </Badge>
        );
    }

    if (hasC3) {
        return (
             <Badge variant="secondary" className="gap-1.5 whitespace-nowrap bg-green-600 text-white hover:bg-green-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Finalizado
            </Badge>
        );
    }

    if (hasC1 && !hasC2) {
        return (
            <Badge variant="destructive" className="gap-1.5 whitespace-nowrap bg-red-600">
                <AlertTriangle className="h-3.5 w-3.5" />
                Falta Conteo 2
            </Badge>
        );
    }
    
    if (hasC1 && hasC2 && !quantitiesMatch) {
         return (
             <Badge variant="destructive" className="gap-1.5 whitespace-nowrap bg-orange-500 text-white">
                <AlertTriangle className="h-3.5 w-3.5" />
                Requiere Conteo 3
            </Badge>
        );
    }

    if (hasC1 && hasC2 && quantitiesMatch) {
         return (
             <Badge variant="secondary" className="gap-1.5 whitespace-nowrap bg-green-600 text-white hover:bg-green-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Conciliado
            </Badge>
        );
    }

    return <span className="text-sm text-muted-foreground">-</span>;
};


export function CountsReportTable({ data }: { data: CountsReportItem[] }) {
    const [searchTerm, setSearchTerm] = useState("");
    const [currentPage, setCurrentPage] = useState(1);

    const filteredData = useMemo(() => {
        const lowercasedFilter = searchTerm.toLowerCase();
        return data.filter((item) =>
            item.ean.toLowerCase().includes(lowercasedFilter) ||
            item.sku.toLowerCase().includes(lowercasedFilter) ||
            item.description.toLowerCase().includes(lowercasedFilter) ||
            item.zoneName.toLowerCase().includes(lowercasedFilter)
        );
    }, [data, searchTerm]);
    
    const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);

    const paginatedData = useMemo(() => {
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        const end = start + ITEMS_PER_PAGE;
        return filteredData.slice(start, end);
    }, [filteredData, currentPage]);
    
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm]);

    const handlePreviousPage = () => {
        setCurrentPage((prev) => Math.max(prev - 1, 1));
    };

    const handleNextPage = () => {
        setCurrentPage((prev) => Math.min(prev + 1, totalPages));
    };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
            <div>
                <CardTitle>Informe de Auditoría de Conteos EAN</CardTitle>
                <CardDescription>Comparativo de cantidades por artículo en cada zona.</CardDescription>
            </div>
            <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                    type="search"
                    placeholder="Buscar por EAN, SKU, Zona..."
                    className="pl-8 sm:w-full"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />
            </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table className="min-w-max">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[200px]">Artículo / SKU</TableHead>
                <TableHead>Zona</TableHead>
                <TableHead className="text-center">Conteo 1</TableHead>
                <TableHead className="text-center">Conteo 2</TableHead>
                <TableHead className="text-center">Conteo 3</TableHead>
                <TableHead className="text-center">Diferencia</TableHead>
                <TableHead className="text-center">Conteo Final</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedData.length > 0 ? (
                paginatedData.map((item) => {
                    const hasC1 = item.qty_c1 > 0;
                    const hasC2 = item.qty_c2 > 0;
                    const hasC3 = item.qty_c3 > 0;
                    const difference = hasC1 && hasC2 ? item.qty_c1 - item.qty_c2 : 0;

                    return (
                        <TableRow key={item.key}>
                            <TableCell>
                                <div className="font-medium">{item.ean}</div>
                                <div className="text-xs text-muted-foreground">{item.sku}</div>
                            </TableCell>
                            <TableCell>{item.zoneName}</TableCell>
                            <TableCell className="text-center font-medium">
                                {item.qty_c1 > 0 ? <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100/80">{item.qty_c1}</Badge> : '-'}
                            </TableCell>
                            <TableCell className="text-center font-medium">
                                {item.qty_c2 > 0 ? <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100/80">{item.qty_c2}</Badge> : '-'}
                            </TableCell>
                             <TableCell className="text-center font-medium">
                                {item.qty_c3 > 0 ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100/80">{item.qty_c3}</Badge> : '-'}
                            </TableCell>
                            <TableCell className="text-center font-bold">
                                {difference !== 0 ? (
                                    <Badge variant="destructive">{difference}</Badge>
                                ) : (
                                    '-'
                                )}
                            </TableCell>
                            <TableCell className="text-center font-bold">
                                {hasC3 ? (
                                    <Badge variant="secondary">{item.qty_c3}</Badge>
                                ) : (
                                    difference === 0 && hasC1 && hasC2 ? (
                                        <Badge variant="secondary">{item.qty_c1}</Badge>
                                    ) : (
                                        '-'
                                    )
                                )}
                            </TableCell>
                            <TableCell>
                                <StatusCell item={item} />
                            </TableCell>
                        </TableRow>
                    );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center">
                    {searchTerm ? "No se encontraron registros con ese criterio." : "No hay datos de informe disponibles para el filtro seleccionado."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
       {totalPages > 1 && (
            <CardFooter className="flex items-center justify-between pt-6">
                <div className="text-xs text-muted-foreground">
                    Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong> ({filteredData.length} registros)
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
