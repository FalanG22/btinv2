# Agente SQL (InventarioBT)

Servicio Node/Express que expone la base MySQL a la app Next.js. Todas las rutas
`/api/*` requieren el header `Authorization: Bearer <API_SECRET_TOKEN>`.

Incluye el login local (tabla `user_credentials`, contraseñas con bcrypt), los
listados paginados (`/api/paged/*`) y los resúmenes de sesiones.

## Puesta en marcha

```powershell
cd sql-agent
npm install
copy .env.example .env   # y completar los valores
npm run local            # escucha en el puerto 3050
```

En la app (`.env.local` de la raíz):

```
API_AGENT_URL="http://127.0.0.1:3050"
API_AGENT_TOKEN="<el mismo API_SECRET_TOKEN>"
AUTH_SECRET="<32+ caracteres aleatorios>"
```

## Login local: primera vez

`npm run setup-auth` crea la tabla `user_credentials` (si no existe) y genera una
contraseña temporal para cada usuario de `users` que todavía no tenga una. Las
claves se escriben en un CSV fuera del repo (por defecto
`C:/BTSCINV/usuarios-claves-temporales.csv`, se puede pasar otra ruta como
argumento); en la base queda solo el hash. Los usuarios deben cambiarla al entrar.

## Gestión del inventario (migración `migrate-inventario`)

Las pantallas **Stock Teórico y Diferencias**, **Series fuera del Maestro**, **Avance del
Inventario** y **Gestión de Inventario** (archivar y empezar otro) necesitan tablas nuevas.
Después de `migrate-mobile.ts`, con backup y fuera del horario de conteo:

```bash
cd sql-agent
npx ts-node --transpile-only scripts/migrate-inventario.ts           # simulacro: muestra lo que haría
npx ts-node --transpile-only scripts/migrate-inventario.ts --apply   # aplica
```

Crea `inventory_archives` + `inventory_archive_{ean,series,stock}` (copia de cada inventario
cerrado, con nombres de zona, usuario y SKU), `inventory_current` (número de inventario en curso;
las colectoras limpian sus lecturas viejas cuando cambia), `stock_teorico` (serie + SKU por
empresa) y los índices de los informes. Si existe la tabla vieja `inventories`, copia esos
archivos al formato nuevo. Es idempotente: se puede correr de nuevo sin riesgo.

- **Series fuera del maestro**: la colectora y la pantalla web dejan registrar una serie que no
  está en el maestro (con confirmación). Quedan en `scans_series` como cualquier lectura y aparecen
  en la pantalla web hasta que un administrador las da de alta con su SKU (si la serie está en el
  stock teórico, se sugiere ese SKU).
- **Stock teórico**: Excel con columnas `Serie` y `SKU`. Una serie cuenta como encontrada si se
  leyó en cualquier conteo. Estados: OK, Faltante, Sobrante, SKU distinto. "Ajustes para ERP"
  exporta las altas y bajas por SKU y el detalle por serie.
