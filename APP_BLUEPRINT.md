# Manual de Arquitectura y Funcionalidad de ZoneScan

Este documento es un plano técnico detallado de la aplicación ZoneScan. Su propósito es servir como una guía exhaustiva para entender y reconstruir la aplicación desde cero, describiendo cada componente, su lógica y su interacción con el resto del sistema.

---

## 1. Visión General y Pila Tecnológica

**ZoneScan** es una aplicación web progresiva (PWA) diseñada para la gestión de inventario en entornos logísticos. Permite a los usuarios escanear productos (por EAN o número de serie) en zonas específicas, gestionar maestros de productos y zonas, y generar informes detallados. La aplicación está diseñada para funcionar con o sin conexión a internet.

-   **Framework Principal:** Next.js 15 (con App Router)
-   **Lenguaje:** TypeScript
-   **Base de Datos:** Google Firestore
-   **Autenticación:** Firebase Authentication (Email/Contraseña)
-   **Estilos:** Tailwind CSS
-   **Componentes de UI:** shadcn/ui
-   **Iconos:** Lucide React
-   **Gestión de Formularios:** React Hook Form
-   **Validación de Esquemas:** Zod
-   **Lógica de Servidor:** Server Actions de Next.js
-   **Base de Datos Offline:** IndexedDB (gestionada con la librería `idb`)

---

## 2. Estructura de Datos (Firestore)

La base de datos en Firestore se organiza en las siguientes colecciones principales a nivel raíz:

-   `users`: Almacena perfiles de usuario.
-   `zones`: Almacena las zonas logísticas.
-   `products`: El maestro de todos los artículos (EAN y Series).
-   `scans`: Registra cada escaneo individual.

### 2.1. Colección `users`
-   **Ruta:** `/users/{userId}`
-   **Propósito:** Almacena información sobre los usuarios registrados. El ID del documento (`userId`) corresponde al UID del usuario en Firebase Authentication.
-   **Esquema:**
    -   `name`: (string) Nombre completo del usuario.
    -   `email`: (string) Correo electrónico.
    -   `role`: (string) Rol del usuario (`admin` o `user`).
    -   `createdAt`: (string) ISO string de la fecha de creación.

### 2.2. Colección `zones`
-   **Ruta:** `/zones/{zoneId}`
-   **Propósito:** Define las ubicaciones físicas donde se realiza el inventario.
-   **Esquema:**
    -   `name`: (string) Nombre único de la zona (ej. "C01-E01").
    -   `description`: (string) Descripción opcional.
    -   `createdAt`: (string) ISO string de la fecha de creación.
    -   `ownerId`: (string) UID del usuario que creó la zona.

### 2.3. Colección `products`
-   **Ruta:** `/products/{productCode}`
-   **Propósito:** Maestro centralizado de todos los artículos válidos. El ID del documento es el propio código del producto (`code`) para garantizar unicidad y búsquedas rápidas.
-   **Esquema:**
    -   `code`: (string) Código EAN o Número de Serie.
    -   `sku`: (string) SKU interno del producto.
    -   `description`: (string) Descripción del producto.
    -   `type`: (string) Tipo de código (`ean` o `serie`).
    -   `ownerId`: (string) UID del usuario que importó el producto.
    -   `createdAt`: (string) ISO string de la fecha de creación.

### 2.4. Colección `scans`
-   **Ruta:** `/scans/{scanId}`
-   **Propósito:** Guarda un registro por cada escaneo realizado.
-   **Esquema:**
    -   `ean`: (string) Código EAN o Número de Serie del artículo escaneado.
    -   `sku`: (string) SKU del artículo (desnormalizado para informes).
    -   `description`: (string) Descripción del artículo (desnormalizado).
    -   `scannedAt`: (string) ISO string del momento exacto del escaneo.
    -   `zoneId`: (string) ID de la zona donde se escaneó.
    -   `zoneName`: (string) Nombre de la zona (desnormalizado).
    -   `userId`: (string) UID del usuario que realizó el escaneo.
    -   `countNumber`: (number) Número de conteo (1, 2, o 3).
    -   `isSerial`: (boolean) `true` si es un escaneo de serie, `false` si es EAN.

---

## 3. Arquitectura y Lógica de Servidor (`src/lib/actions.ts`)

La lógica de negocio que interactúa con la base de datos se centraliza en **Server Actions** dentro de `src/lib/actions.ts`. Estas funciones se ejecutan en el servidor, garantizando la seguridad.

-   **Inicialización del Admin SDK:** El archivo `src/lib/firebase-admin.ts` inicializa el SDK de administrador de Firebase, permitiendo que las Server Actions operen con permisos elevados para realizar tareas como crear usuarios o escribir datos en Firestore.
-   **Funciones CRUD:**
    -   **Usuarios:** `createUser`, `updateUser`, `deleteUser`. Gestionan usuarios en Firebase Auth y sus perfiles en Firestore. `createUser` también asigna un `custom claim` de rol.
    -   **Zonas:** `addZonesBatch`, `updateZone`, `deleteZone`. Permiten la creación masiva y la gestión individual de zonas.
    -   **Productos (Maestros):** `addEanProductsFromCsv`, `addSeriesProductsFromCsv`, `deleteAllProducts`. Procesan archivos CSV y los guardan en la colección `products`.
    -   **Escaneos:** `addScansBatch`, `addSerialsBatch`, `deleteScanByEan`, `deleteAllScans`. Gestionan el guardado de los escaneos realizados.

---

## 4. Funcionalidad Offline (`src/lib/idb.ts`)

La capacidad de operar sin conexión es crítica. Se logra mediante `IndexedDB`.

-   **Base de Datos Local:** Se crea una base de datos `ZoneScanDB_v2` con un almacén de objetos `products`.
-   **Sincronización:**
    -   Al iniciar sesión o al presionar el botón "Actualizar Maestro", la función `refreshProductsInLocalStorage` (una Server Action) obtiene todos los productos de Firestore.
    -   Los datos se envían al cliente, y la función `saveProducts` en `idb.ts` borra el almacén local y lo llena con la nueva lista de productos.
-   **Validación Offline:**
    -   Durante el escaneo (EAN o Series), cada código se valida localmente usando `getProductByCode` de `idb.ts`. Esto permite una validación instantánea sin necesidad de conexión a internet.
-   **Almacenamiento en Tránsito:**
    -   Los escaneos de una sesión activa (EAN o Series) se guardan en el `localStorage` del navegador. La clave de almacenamiento es dinámica e incluye el ID de la zona y el número de conteo (ej. `stagedScans_zoneId_1`).
    -   Esto garantiza que si el usuario cierra la pestaña o pierde la conexión, los escaneos no se pierden. Al volver a la misma sesión, se cargan desde el `localStorage`.
    -   La aplicación tiene un listener para el evento `online` del navegador. Si detecta que la conexión se ha recuperado, intenta subir automáticamente los escaneos pendientes.

---

## 5. Módulos y Componentes de la Aplicación

### Módulo de Autenticación (`/login`)
-   **Componente:** `src/app/login/page.tsx`
-   **Lógica:** Utiliza el hook `useUser` de Firebase para verificar el estado de autenticación. Si el usuario ya está logueado, lo redirige a `/dashboard`. De lo contrario, muestra un formulario de inicio de sesión.
-   **Funcionalidad:** El formulario usa `react-hook-form` y `zod` para validación. Al enviar, llama a la función `signInWithEmailAndPassword` de Firebase Auth. Gestiona los errores de autenticación comunes.

### Módulo Principal (`/dashboard`)
-   **Componente:** `src/app/dashboard/page.tsx`
-   **Lógica:** Muestra tarjetas de estadísticas y un gráfico. Los datos se calculan en tiempo real usando hooks `useCollection` que leen las colecciones `scans`, `zones` y `products`.
-   **Componentes Clave:**
    -   **Tarjetas de Resumen:** Muestran conteos de escaneos de hoy (EAN/Serie), zonas activas y total de artículos.
    -   **Gráfico de Barras (Recharts):** Visualiza los escaneos EAN agrupados por zona y número de conteo.
    -   **Botón `RefreshProductsButton`:** Dispara la lógica de sincronización de la base de datos local (IndexedDB).

### Módulos de Escaneo (`/ean` y `/serials`)
-   **Componentes:** `src/app/dashboard-client.tsx` (para EAN) y `src/app/serials/serials-client.tsx` (para Series).
-   **Flujo de Usuario (3 Pasos):**
    1.  **Selección de Zona:** El usuario elige una zona de un `Combobox`.
    2.  **Selección de Conteo:** El usuario elige el número de conteo (1, 2, o 3).
    3.  **Escaneo:**
        -   Un campo de texto con `autoFocus` permite la entrada manual o con lector de códigos de barras.
        -   Cada entrada se valida localmente (IndexedDB y duplicados en el caso de series).
        -   Los escaneos válidos se añaden a una lista de "preparados" (guardada en `localStorage`) y se muestran en una tabla.
-   **Finalización de Sesión:**
    -   El botón "Finalizar y Subir" primero genera y descarga un archivo **XLSX** con el resumen de la sesión.
    -   Luego, llama a la Server Action correspondiente (`addScansBatch` o `addSerialsBatch`) para guardar los datos en Firestore.
    -   Si no hay conexión, los datos permanecen en `localStorage`.

### Módulo de Gestión de Zonas (`/zones`)
-   **Componentes:** `src/app/zones/page.tsx`, `zones-table.tsx`, `zone-dialog.tsx`, `zone-builder-dialog.tsx`, `print-zones-dialog.tsx`.
-   **Funcionalidad:**
    -   **`ZonesTable`:** Muestra una lista paginada de todas las zonas desde Firestore. Cada fila tiene un menú de acciones (Editar, Eliminar).
    -   **`ZoneDialog`:** Un modal para editar el nombre y la descripción de una zona.
    -   **`ZoneBuilderDialog`:** Un modal para crear zonas de forma masiva, definiendo prefijos y rangos para calles y estanterías (ej. C01-C05, E01-E04). Muestra una vista previa antes de la creación.
    -   **`PrintZonesDialog`:** Permite seleccionar un rango de zonas y abrir una nueva pestaña (`/zones/print`) con etiquetas listas para imprimir, cada una con el nombre de la zona y un código QR.

### Módulos de Maestros (`/articles-ean` y `/articles-series`)
-   **Componentes:** `page.tsx`, `ean-articles-table.tsx`, `ean-csv-upload.tsx`, `ean-csv-info-dialog.tsx` (y sus equivalentes para Series).
-   **Funcionalidad:**
    -   **Tabla de Artículos:** Muestra una lista paginada de los productos del maestro desde Firestore, filtrada por tipo (`ean` o `serie`).
    -   **Subida de CSV (`...-csv-upload.tsx`):**
        -   Utiliza la librería `papaparse` para leer un archivo CSV en el cliente.
        -   Envía los datos procesados a la Server Action `addEanProductsFromCsv` o `addSeriesProductsFromCsv`.
        -   Una vez importado, dispara la actualización de la base de datos local (IndexedDB).
    -   **`...-csv-info-dialog.tsx`:** Un modal informativo que explica al usuario el formato exacto que debe tener el archivo CSV.

### Módulos de Informes
Todos los módulos de informes leen datos de Firestore y los procesan en el cliente para generar las visualizaciones. Usan el componente `ExportButton` para descargar los datos de la tabla actual como un archivo XLSX.

-   **/scans:** Historial de escaneos, agrupados por EAN, zona y conteo.
-   **/report:** Informe de cruce de conteos para auditoría.
-   **/sku-summary:** Cantidades totales agrupadas por SKU.
-   **/zone-summary:** Cantidades totales agrupadas por Zona.
-   **/sku-summary-by-zone:** El informe más detallado, permite filtrar por zona.

---

Espero que esta guía te sea de gran utilidad. Contiene el "ADN" de la aplicación y debería ser suficiente para guiar a cualquier desarrollador o sistema de IA en su reconstrucción o evolución.