import fs from "fs";
import { Readable } from "stream";
import { getCurrentUser } from "@/lib/auth";
import { APK_FILE, getApkInfo } from "@/lib/apk";

export const dynamic = "force-dynamic";

// Descarga del APK de la colectora. Pide sesión iniciada en la web.
export async function GET() {
  let user = null;
  try { user = await getCurrentUser(); } catch { /* sin agente: se trata como sin sesión */ }
  if (!user) return new Response("Iniciá sesión para descargar la app.", { status: 401 });
  const info = getApkInfo();
  if (!info) return new Response("Todavía no hay un APK publicado.", { status: 404 });
  const stream = Readable.toWeb(fs.createReadStream(APK_FILE)) as unknown as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="btscinv-colectora-${info.version}.apk"`,
      "Content-Length": String(info.size),
      "Cache-Control": "no-store",
    },
  });
}
