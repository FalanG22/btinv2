
import {
  AreaChart,
  ScanLine,
  MapPin,
  Hash,
  LayoutDashboard,
  ListChecks,
  Users,
  Package,
  BarChartHorizontal,
  History,
  FileText,
  FileKey,
  Landmark,
  Warehouse,
  User,
  Monitor,
  ScanSearch,
  Shield,
  Archive,
  Printer, // Added Printer icon
  Smartphone,
  ClipboardCheck,
  Gauge,
  PackageX,
} from "lucide-react";

export type NavItem = {
  href: string;
  icon: React.ElementType;
  label: string;
  roles: Array<"admin" | "user" | "Etiquetas">;
  isReport?: boolean;
  isMaster?: boolean;
  isHistory?: boolean;
  isScan?: boolean;
  isAdmin?: boolean;
};

export const navItems: NavItem[] = [
  { href: "/dashboard", icon: LayoutDashboard, label: "Panel", roles: ["admin", "user", "Etiquetas"] },
  { href: "/ean", icon: ScanLine, label: "Escanear EAN", roles: ["admin", "user"], isScan: true },
  { href: "/ean-mp", icon: ScanSearch, label: "Escanear MP", roles: ["admin", "user"], isScan: true },
  { href: "/serials", icon: FileKey, label: "Escanear Series", roles: ["admin", "user"], isScan: true },
  { href: "/zones", icon: MapPin, label: "Zonas", roles: ["admin", "user"] },
  { href: "/colectora", icon: Smartphone, label: "Colectora (APK)", roles: ["admin", "user"] },
  { href: "/my-history", icon: User, label: "Mi Historial", roles: ["admin", "user"]},
  
  // Admin Section
  { href: "/users", icon: Users, label: "Usuarios", roles: ["admin"], isAdmin: true },
  { href: "/admin/inventory", icon: Archive, label: "Gestión de Inventario", roles: ["admin"], isAdmin: true },
  { href: "/stock-teorico", icon: ClipboardCheck, label: "Stock Teórico y Diferencias", roles: ["admin"], isAdmin: true },
  { href: "/series-sin-maestro", icon: PackageX, label: "Series fuera del Maestro", roles: ["admin"], isAdmin: true },
  { href: "/admin/print-zpl", icon: Printer, label: "Impresión ZPL", roles: ["admin", "Etiquetas"], isAdmin: true },
  
  { href: "/devices", icon: Monitor, label: "Colectoras", roles: ["admin"], isAdmin: true },
  { href: "/company-sessions", icon: Monitor, label: "Sesiones Empresa", roles: ["admin"] },
  { href: "/articles-ean", icon: FileText, label: "Maestro EAN", roles: ["admin"], isMaster: true },
  { href: "/articles-series", icon: FileKey, label: "Maestro Series", roles: ["admin"], isMaster: true },
  { href: "/scans", icon: History, label: "Historial EAN", roles: ["admin", "user"], isHistory: true },
  { href: "/serials-history", icon: History, label: "Historial Series", roles: ["admin", "user"], isHistory: true },
  { href: "/avance", icon: Gauge, label: "Avance del Inventario", roles: ["admin", "user"], isReport: true },
  { href: "/report", icon: ListChecks, label: "Informe Conteos (EAN)", roles: ["admin", "user"], isReport: true },
  { href: "/report-series", icon: ListChecks, label: "Informe Conteos (Series)", roles: ["admin", "user"], isReport: true },
  { href: "/sku-summary-by-zone", icon: Landmark, label: "Resumen SKU/Zona (EAN)", roles: ["admin", "user"], isReport: true },
  { href: "/zone-summary", icon: BarChartHorizontal, label: "Resumen por Zona (EAN)", roles: ["admin", "user"], isReport: true },
  { href: "/zone-summary-series", icon: BarChartHorizontal, label: "Resumen por Zona (Series)", roles: ["admin", "user"], isReport: true },
];
