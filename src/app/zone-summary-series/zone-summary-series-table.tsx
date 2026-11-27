
"use client";

import type { ZoneSummarySeriesItem } from "./page";
import { useState, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";

export function ZoneSummarySeriesTable({ data }: { data: ZoneSummarySeriesItem[] }) {
    const [searchTerm, setSearchTerm] = useState("");

    const filteredData = useMemo(() => {
        const s = searchTerm.toLowerCase();
        return data.filter(i => (i.zoneName || "").toLowerCase().includes(s));
    }, [data, searchTerm]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
            <CardTitle className="text-lg">Resumen de Series por Zona</CardTitle>
            <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Buscar zona..." className="pl-8 h-9" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
            </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Zona</TableHead>
                <TableHead className="text-center">C1</TableHead>
                <TableHead className="text-center">C2</TableHead>
                <TableHead className="text-center">C3</TableHead>
                <TableHead className="text-center">Diferencia</TableHead>
                <TableHead className="text-center">Conteo Final</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredData.length > 0 ? filteredData.map(i => {
                   const c1 = Number(i.count1 || 0);
                   const c2 = Number(i.count2 || 0);
                   const c3 = Number(i.count3 || 0);
                   const diff = (c1 > 0 && c2 > 0) ? c1 - c2 : 0;
                   const final = c3 > 0 ? c3 : (diff === 0 && c1 > 0 ? c1 : null);
                  return (
                    <TableRow key={i.zoneName}>
                      <TableCell className="font-bold text-xs">{i.zoneName}</TableCell>
                      <TableCell className="text-center text-xs">{c1 || '-'}</TableCell>
                      <TableCell className="text-center text-xs">{c2 || '-'}</TableCell>
                      <TableCell className="text-center text-xs">{c3 || '-'}</TableCell>
                      <TableCell className="text-center">{diff !== 0 ? <Badge variant="destructive" className="h-5 py-0 text-xs">{diff}</Badge> : '-'}</TableCell>
                      <TableCell className="text-center">{final !== null ? <Badge variant="secondary" className="bg-green-100 text-green-900 text-xs h-5 py-0 font-bold">{final}</Badge> : '-'}</TableCell>
                    </TableRow>
                  );
                }) : <TableRow><TableCell colSpan={6} className="h-24 text-center">Sin resultados.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
