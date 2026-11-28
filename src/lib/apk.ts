// APK de las colectoras publicada en el servidor. Se guarda FUERA de la carpeta de la app
// (por defecto ~/btscinv/apk) para que las actualizaciones de la web no la borren.
import fs from "fs";
import os from "os";
import path from "path";

export const APK_DIR = process.env.APK_DIR || path.join(os.homedir(), "btscinv", "apk");
export const APK_FILE = path.join(APK_DIR, "btscinv-colectora.apk");
const INFO_FILE = path.join(APK_DIR, "latest.json");

export type ApkInfo = { version: string; versionCode: number; builtAt: string; size: number };

/** Datos del APK publicado, o null si todavía no hay uno. */
export function getApkInfo(): ApkInfo | null {
  try {
    const size = fs.statSync(APK_FILE).size;
    const meta = JSON.parse(fs.readFileSync(INFO_FILE, "utf8"));
    return { version: String(meta.version ?? "?"), versionCode: Number(meta.versionCode ?? 0), builtAt: String(meta.builtAt ?? ""), size };
  } catch {
    return null;
  }
}
