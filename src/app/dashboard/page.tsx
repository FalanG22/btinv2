
"use client";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartConfig,
} from "@/components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis, Legend } from "recharts";
import PageHeader from "@/components/page-header";
import { UnknownSeriesBanner } from "@/components/unknown-series-banner";
import { ScanLine, MapPin, Box, ScanSearch, FileKey, Printer, Download } from "lucide-react";
import { useState, useEffect } from "react";
import { RefreshProductsButton } from "./refresh-products-button";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { getDashboardStatsServer, getEanChartData, getSeriesChartData, getDashboardData } from "@/lib/actions";
import { TestConnectionButton } from "./test-connection-button";
import { useIsMobile } from "@/hooks/use-mobile";
import Link from 'next/link';
import { Button } from "@/components/ui/button";


export default function DashboardPage() {
  const { user, isUserLoading } = useUser();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  
  const [stats, setStats] = useState<Record<string, number>>({
    eanScansTotal: 0,
    seriesScansTotal: 0,
    activeZones: 0,
    totalItems: 0,
  });
  const [eanChartData, setEanChartData] = useState([]);
  const [seriesChartData, setSeriesChartData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
  const { data: userProfile, isLoading: isProfileLoading } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (user && userProfile && userProfile.company && userProfile.role !== 'Etiquetas') {
      const fetchData = async () => {
        setIsLoading(true);
        try {
          const [statsResult, eanChartResult, seriesChartResult] = await getDashboardData(user.uid, userProfile.company);

          setStats(statsResult || { eanScansTotal: 0, seriesScansTotal: 0, activeZones: 0, totalItems: 0 });
          setEanChartData(eanChartResult || []);
          setSeriesChartData(seriesChartResult || []);

        } catch (error: any) {
          toast({
            title: "Error al cargar el panel",
            description: error.message,
            variant: "destructive",
          });
        } finally {
          setIsLoading(false);
        }
      };
      fetchData();
    } else if (!isUserLoading && !isProfileLoading) {
      setIsLoading(false);
    }
  }, [user, userProfile, isUserLoading, isProfileLoading, toast]);


  const chartConfig = {
    count1: { label: "Conteo 1", color: "hsl(var(--chart-1))" },
    count2: { label: "Conteo 2", color: "hsl(var(--chart-2))" },
    count3: { label: "Conteo 3", color: "hsl(var(--chart-3))" },
  } satisfies ChartConfig;

  const pageTitle = user?.displayName
    ? `Panel de Control de ${user.displayName}`
    : "Panel de Control";
  
  const finalLoadingState = isLoading || isUserLoading || isProfileLoading;

  if (finalLoadingState) {
    return (
        <div className="flex flex-1 flex-col gap-4 md:gap-8">
            <PageHeader title="Cargando Panel..." />
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
            </div>
             <div className="grid gap-4 md:gap-8 lg:grid-cols-2">
                <Skeleton className="h-80" />
                <Skeleton className="h-80" />
             </div>
        </div>
    )
  }

  if (userProfile?.role === 'Etiquetas') {
    return (
        <div className="flex flex-1 items-center justify-center" style={{ minHeight: 'calc(100vh - 150px)'}}>
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle className="text-center">Acceso Rápido</CardTitle>
                    <CardDescription className="text-center">Tu rol está configurado para la impresión de etiquetas.</CardDescription>
                </CardHeader>
                <CardContent>
                    <Link href="/admin/print-zpl" passHref>
                        <Button className="w-full h-20 text-lg" size="lg">
                            <Printer className="mr-4 h-6 w-6" />
                            Ir a Impresión de Etiquetas ZPL
                        </Button>
                    </Link>
                </CardContent>
            </Card>
        </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-8">
      <PageHeader
        title={pageTitle}
        description="Un resumen de tu actividad de escaneo."
      >
        <div className="flex items-center gap-2">
            <RefreshProductsButton />
            <Button asChild variant="outline" size="icon" className="h-auto w-11 self-stretch" title="Descargar APK de la colectora" aria-label="Descargar APK de la colectora">
              <a href="/api/apk" download><Download className="h-5 w-5" /></a>
            </Button>
        </div>
      </PageHeader>

      {userProfile?.role === 'admin' && <UnknownSeriesBanner company={userProfile.company} />}

      {isMobile && (
        <Card>
          <CardHeader>
            <CardTitle>Acciones Rápidas</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4">
            <Link href="/ean" passHref>
              <Button className="w-full justify-start h-14 text-base" variant="outline">
                <ScanLine className="mr-4 h-6 w-6" />
                Escanear EAN
              </Button>
            </Link>
             <Link href="/ean-mp" passHref>
              <Button className="w-full justify-start h-14 text-base" variant="outline">
                <ScanSearch className="mr-4 h-6 w-6" />
                Escanear MP
              </Button>
            </Link>
            <Link href="/serials" passHref>
              <Button className="w-full justify-start h-14 text-base" variant="outline">
                <FileKey className="mr-4 h-6 w-6" />
                Escanear Series
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-blue-50 border-blue-200 dark:bg-blue-950 dark:border-blue-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-blue-800 dark:text-blue-200">Total EANs Escaneados</CardTitle>
            <ScanLine className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </CardHeader>
          <CardContent>
             {finalLoadingState ? <Skeleton className="h-8 w-1/4" /> : <div className="text-2xl font-bold text-blue-900 dark:text-blue-100">{stats.eanScansTotal.toLocaleString()}</div>}
          </CardContent>
        </Card>
        <Card className="bg-violet-50 border-violet-200 dark:bg-violet-950 dark:border-violet-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-violet-800 dark:text-violet-200">Total Series Escaneadas</CardTitle>
            <ScanLine className="h-5 w-5 text-violet-600 dark:text-violet-400" />
          </CardHeader>
          <CardContent>
            {finalLoadingState ? <Skeleton className="h-8 w-1/4" /> : <div className="text-2xl font-bold text-violet-900 dark:text-violet-100">{stats.seriesScansTotal.toLocaleString()}</div>}
          </CardContent>
        </Card>
        <Card className="bg-green-50 border-green-200 dark:bg-green-950 dark:border-green-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-green-800 dark:text-green-200">Zonas Activas</CardTitle>
            <MapPin className="h-5 w-5 text-green-600 dark:text-green-400" />
          </CardHeader>
          <CardContent>
            {finalLoadingState ? <Skeleton className="h-8 w-1/4" /> : <div className="text-2xl font-bold text-green-900 dark:text-green-100">{stats.activeZones.toLocaleString()}</div>}
          </CardContent>
        </Card>
        <Card className="bg-orange-50 border-orange-200 dark:bg-orange-950 dark:border-orange-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-orange-800 dark:text-orange-200">Total Artículos</CardTitle>
            <Box className="h-5 w-5 text-orange-600 dark:text-orange-400" />
          </CardHeader>
          <CardContent>
            {finalLoadingState ? <Skeleton className="h-8 w-1/4" /> : <div className="text-2xl font-bold text-orange-900 dark:text-orange-100">{stats.totalItems.toLocaleString()}</div>}
          </CardContent>
        </Card>
      </div>
      {!isMobile && (
        <div className="grid gap-4 md:gap-8 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Escaneos por Zona y Conteo (EAN)</CardTitle>
              <CardDescription>Comparación de unidades EAN escaneadas.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto pl-2">
              {finalLoadingState ? (
                  <div className="flex items-center justify-center h-[350px]">
                      <p className="text-muted-foreground">Cargando datos del gráfico...</p>
                  </div>
              ) : eanChartData.length > 0 ? (
                  <div style={{ width: '100%', minWidth: eanChartData.length * 50 }}>
                      <ChartContainer config={chartConfig} className="h-[350px] w-full">
                      <BarChart
                          accessibilityLayer
                          data={eanChartData}
                          margin={{ top: 20, right: 20, bottom: 40, left: 20 }}
                      >
                          <CartesianGrid vertical={false} />
                          <XAxis dataKey="name" tickLine={false} tickMargin={10} axisLine={false} angle={-45} textAnchor="end" />
                          <YAxis tickLine={false} axisLine={false} tickMargin={10} allowDecimals={false} />
                          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                          <Legend />
                          <Bar dataKey="count1" fill="var(--color-count1)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="count2" fill="var(--color-count2)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="count3" fill="var(--color-count3)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                      </ChartContainer>
                  </div>
              ) : (
                  <div className="flex items-center justify-center h-[350px]">
                      <p className="text-muted-foreground">No hay datos de escaneos EAN para mostrar.</p>
                  </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Escaneos por Zona y Conteo (Series)</CardTitle>
              <CardDescription>Comparación de series únicas escaneadas.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto pl-2">
              {finalLoadingState ? (
                  <div className="flex items-center justify-center h-[350px]">
                      <p className="text-muted-foreground">Cargando datos del gráfico...</p>
                  </div>
              ) : seriesChartData.length > 0 ? (
                  <div style={{ width: '100%', minWidth: seriesChartData.length * 50 }}>
                      <ChartContainer config={chartConfig} className="h-[350px] w-full">
                      <BarChart
                          accessibilityLayer
                          data={seriesChartData}
                          margin={{ top: 20, right: 20, bottom: 40, left: 20 }}
                      >
                          <CartesianGrid vertical={false} />
                          <XAxis dataKey="name" tickLine={false} tickMargin={10} axisLine={false} angle={-45} textAnchor="end" />
                          <YAxis tickLine={false} axisLine={false} tickMargin={10} allowDecimals={false} />
                          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                          <Legend />
                          <Bar dataKey="count1" fill="var(--color-count1)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="count2" fill="var(--color-count2)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="count3" fill="var(--color-count3)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                      </ChartContainer>
                  </div>
              ) : (
                  <div className="flex items-center justify-center h-[350px]">
                      <p className="text-muted-foreground">No hay datos de escaneos de Series para mostrar.</p>
                  </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
