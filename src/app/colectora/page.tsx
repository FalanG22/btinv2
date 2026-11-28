import PageHeader from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Download } from "lucide-react";
import { getApkInfo } from "@/lib/apk";

export const dynamic = "force-dynamic";

export default function ColectoraPage() {
    const info = getApkInfo();
    return (
        <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-8">
            <PageHeader title="Colectora (APK)" description="App Android para las colectoras Zebra TC20: escaneo sin conexión, con envío automático." />
            <Card className="max-w-xl">
                <CardHeader>
                    <CardTitle>{info ? `Versión ${info.version}` : "Sin APK publicado"}</CardTitle>
                    <CardDescription>
                        {info
                            ? `${(info.size / 1048576).toFixed(1)} MB · generada el ${info.builtAt ? new Date(info.builtAt).toLocaleString("es-AR") : "?"}`
                            : "Todavía no se publicó ninguna versión en el servidor."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                    {info && (
                        <Button asChild size="lg">
                            <a href="/api/apk" download><Download className="mr-2 h-4 w-4" />Descargar APK</a>
                        </Button>
                    )}
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                        <li>Desde la colectora, entrá a esta página con tu usuario y descargá el APK.</li>
                        <li>Abrilo desde las descargas. Si Android lo pide, permití "instalar apps de esta fuente".</li>
                        <li>Al abrir la app, ingresá con tu usuario de siempre. La primera vez baja el maestro (unos minutos).</li>
                        <li>Para actualizar, descargá la versión nueva e instalala encima: no se pierden las lecturas pendientes.</li>
                    </ol>
                </CardContent>
            </Card>
        </div>
    );
}
