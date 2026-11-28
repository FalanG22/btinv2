// Interpretación de lo que lee el escáner (lector de la colectora, cámara o teclado).
//
// Las etiquetas con QR traen: EAN % lote % % serie
//   SOGRIB090200E%2610%%1851851  ->  ean = SOGRIB090200E, lote = 2610, serie = 1851851
// Cualquier lectura sin "%" es un código de barras común y se usa entera.
// El texto NO se decodifica como URL: "%26" parece un "&" codificado y "%%" rompería la decodificación.
// Este módulo lo usan la web y la APK para que las dos lean igual (no depende de React ni del navegador).

export type ParsedLabel =
  | { kind: 'qr'; raw: string; ean: string; lote: string | null; serial: string }
  | { kind: 'plain'; raw: string; code: string };

const trim = (s: string) => s.replace(/[\r\n\t]+/g, '').trim();

/** Quita los ceros a la izquierda de una serie ("00123" -> "123"), igual que la pantalla de series. */
export function normalizeSerial(serial: string): string {
  return trim(serial).replace(/^0+/, '');
}

export function parseLabel(input: string): ParsedLabel | null {
  const raw = trim(input ?? '');
  if (!raw) return null;
  if (!raw.includes('%')) return { kind: 'plain', raw, code: raw };

  const parts = raw.split('%');
  const ean = trim(parts[0]);
  const serial = trim(parts[parts.length - 1]);
  if (!ean || !serial) return null; // QR incompleto: se descarta, no se adivina
  // Lote: el primer tramo no vacío entre el EAN y la serie (puede no existir).
  const middle = parts.slice(1, -1).map(trim).find(p => p.length > 0);
  return { kind: 'qr', raw, ean, lote: middle ?? null, serial };
}

/** Código a usar en la pantalla de series: la serie del QR, o el código común normalizado. */
export function serialFromLabel(p: ParsedLabel): string {
  return normalizeSerial(p.kind === 'qr' ? p.serial : p.code);
}

/** Código a usar en las pantallas de EAN / MP: el EAN del QR, o el código común. */
export function eanFromLabel(p: ParsedLabel): string {
  return p.kind === 'qr' ? p.ean : p.code;
}
