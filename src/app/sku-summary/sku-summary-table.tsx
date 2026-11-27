
"use client";

import type { SkuSummaryItem } from "@/lib/data";
import { useState, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search, ScanLine, Hash } from "lucide-react";
import { cn } from "@/lib/utils";

const formatNumber = (num: any): number => {
    if (num === null || num === undefined) return 0;
    const n = typeof num === 'number' ? num : Number(String(num).replace(',', '.'));
    return isNaN(n) ? 0 : parseFloat(n.toFixed(2));
}

export function SkuSummaryTable({ data }: { data: SkuSummaryItem[] }) {
    const [searchTerm, setSearchTerm] = useState("");

    const filteredData = useMemo(() => {
        const s = searchTerm.toLowerCase();
        return data.filter(i => i.sku.toLowerCase().includes(s) || i.description.toLowerCase().includes(s));
    }, [data, searchTerm]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
            <CardTitle className="text-lg">Resumen Global por SKU</CardTitle>
            <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Buscar SKU o descripción..." className="pl-8 h-9" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
            </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>SKU / Descripción</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="text-center">C1</TableHead>
                <TableHead className="text-center">C2</TableHead>
                <TableHead className="text-center">C3</TableHead>
                <TableHead className="text-center">Conteo Final</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredData.length > 0 ? filteredData.map(i => (
                <TableRow key={`${i.sku}-${i.isSerial}`}>
                  <TableCell>
                      <div className="font-bold text-xs">{i.sku}</div>
                      <div className="text-[10px] text-muted-foreground">{i.description}</div>
                  </TableCell>
                   <TableCell>
                    {i.isSerial ? <Badge variant="outline" className="text-[10px] h-5 py-0 px-2 text-violet-700 bg-violet-50">Serie</Badge> : <Badge variant="outline" className="text-[10px] h-5 py-0 px-2 text-blue-700 bg-blue-50">EAN</Badge>}
                  </TableCell>
                  <TableCell className="text-center text-xs">{formatNumber(i.count1) || '-'}</TableCell>
                  <TableCell className="text-center text-xs">{formatNumber(i.count2) || '-'}</TableCell>
                  <TableCell className="text-center text-xs">{formatNumber(i.count3) || '-'}</TableCell>
                  <TableCell className="text-center"><Badge variant="secondary" className="bg-green-100 text-green-900 text-xs h-5 py-0 px-2 font-bold">{formatNumber(i.finalCount)}</Badge></TableCell>
                </TableRow>
              )) : <TableRow><TableCell colSpan={6} className="h-24 text-center">Sin resultados.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
