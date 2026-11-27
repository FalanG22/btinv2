# Guía Completa de Funciones de ZoneScan

Este documento ofrece una descripción detallada de cada sección y funcionalidad dentro de la aplicación ZoneScan.

---

## 1. Panel de Control (`/dashboard`)

Es la página principal de la aplicación y ofrece un resumen visual de la actividad de escaneo.

-   **Tarjetas de Estadísticas:**
    -   **Escaneos EAN Hoy:** Muestra el número total de artículos de tipo EAN escaneados durante el día actual.
    -   **Escaneos Serie Hoy:** Muestra el número total de artículos de tipo Serie escaneados durante el día actual.
    -   **Zonas Activas:** Indica el número total de zonas logísticas que han sido creadas en el sistema.
    -   **Total Artículos:** Presenta la cantidad total de artículos (EAN y Series) registrados en los maestros.
-   **Gráfico de Escaneos por Zona:**
    -   Un gráfico de barras que compara la cantidad de unidades escaneadas para cada uno de los tres conteos (`Conteo 1`, `Conteo 2`, `Conteo 3`) en las diferentes zonas. Es ideal para visualizar el progreso del inventario.
-   **Botón "Actualizar Maestro":**
    -   Esta función es crucial para el modo offline. Al presionarlo, la aplicación descarga la lista más reciente de productos (EAN y Series) desde el servidor y la guarda en la base de datos local del navegador (IndexedDB). Esto asegura que los escaneos se puedan validar correctamente incluso sin conexión a internet.

---

## 2. Escaneo de Artículos

### 2.1. Escanear EAN (`/ean`)

Esta es la función principal para el inventario de artículos que se cuentan por cantidad (no únicos). El proceso está dividido en tres pasos para garantizar la precisión.

-   **Paso 1: Seleccionar Zona:** El usuario elige la zona logística donde realizará el escaneo.
-   **Paso 2: Seleccionar Conteo:** El usuario selecciona el número de conteo que está realizando (1, 2, o 3).
-   **Paso 3: Escanear:**
    -   **Entrada de EAN:** El usuario puede escanear códigos de barras o introducirlos manualmente.
    -   **Validación Offline:** Cada código introducido se valida contra la base de datos local (IndexedDB). Si el código no existe o es de tipo "Serie", se muestra un error y se emite un sonido distintivo.
    -   **Escaneos Preparados:** Los escaneos válidos se añaden a una lista de "Escaneos Preparados". Esta lista agrupa los EANs y muestra la cantidad total escaneada para cada uno. Los datos se guardan en el `localStorage` del navegador, garantizando que no se pierdan si se cierra la pestaña o se pierde la conexión.
    -   **Gestión de Cantidades:** El usuario puede reducir la cantidad de un EAN escaneado (eliminando el último escaneo) o eliminar todas las unidades de un EAN de la lista.
    -   **Finalizar y Subir:** Al finalizar, se realizan dos acciones:
        1.  **Descarga de XLSX:** Se genera y descarga automáticamente un archivo Excel con un resumen detallado de la sesión de escaneo (zona, conteo, EAN, SKU, cantidad, etc.).
        2.  **Carga al Servidor:** Los datos se envían al servidor para su almacenamiento permanente. Si el usuario está offline, los datos permanecen guardados localmente y se subirán automáticamente cuando se recupere la conexión.

### 2.2. Escanear Series (`/serials`)

Similar al escaneo de EAN, pero diseñado para artículos con números de serie únicos.

-   **Proceso de 3 Pasos:** Idéntico al de EAN (seleccionar zona y conteo).
-   **Validación de Duplicados:** La diferencia clave es que la aplicación no permite escanear el mismo número de serie dos veces en la misma sesión.
-   **Validación Offline:** Se valida que el número de serie exista en el maestro local y que sea del tipo "Serie".
-   **Series Preparadas:** Los números de serie escaneados se muestran en una lista simple.
-   **Finalizar y Subir:** El proceso es el mismo que para los EANs, generando un archivo XLSX y subiendo los datos al servidor.

---

## 3. Gestión de Zonas (`/zones`)

Esta sección permite la administración de las ubicaciones físicas donde se realiza el escaneo.

-   **Tabla de Zonas:** Muestra una lista de todas las zonas creadas con su nombre, descripción y fecha de creación.
-   **Acciones:**
    -   **Editar:** Permite modificar el nombre y la descripción de una zona existente.
    -   **Eliminar:** Borra una zona del sistema.
-   **Añadir Zonas (Constructor de Zonas):**
    -   Una herramienta para crear múltiples zonas de forma masiva. El usuario define un patrón (ej., Calle C01-C05, Estantería E01-E04) y la aplicación genera automáticamente todas las combinaciones (C01-E01, C01-E02, etc.), mostrando una vista previa antes de la creación.
-   **Imprimir Zonas:**
    -   Permite seleccionar un rango de zonas (ej., desde C01-E01 hasta C05-E04) para generar una página imprimible con etiquetas. Cada etiqueta contiene el nombre de la zona y un código QR, facilitando la identificación y el escaneo en el almacén.

---

## 4. Maestros (Solo Administradores)

Estas secciones son para la gestión de los datos maestros de productos.

### 4.1. Maestro EAN (`/articles-ean`)

-   **Tabla de Artículos EAN:** Muestra todos los productos de tipo EAN que el sistema reconocerá como válidos, con su código, SKU y descripción.
-   **Búsqueda:** Permite filtrar y encontrar artículos rápidamente.
-   **Subir CSV de EANs:** La función principal de esta página. Permite a los administradores importar una lista de productos EAN desde un archivo CSV.
    -   **Formato CSV:** Un diálogo informativo explica el formato exacto que debe tener el archivo (columnas `code`, `sku`, `desc`).
-   **Eliminar EANs:** Un botón para borrar completamente todos los artículos EAN del maestro.

### 4.2. Maestro Series (`/articles-series`)

-   Funciona de manera idéntica a la gestión de EANs, pero para los artículos de tipo Serie.

---

## 5. Historial de Escaneos (`/scans`)

Ofrece una vista consolidada de toda la actividad de escaneo.

-   **Tabla Agrupada:** Muestra un registro por cada artículo único, agrupando la cantidad total escaneada. Las columnas incluyen Código, SKU, Descripción, Tipo (EAN o Serie), Cantidad, Zona (la última donde se escaneó), Conteo y la fecha y hora del último escaneo.
-   **Paginación y Búsqueda:** Facilita la navegación y la búsqueda de registros específicos.
-   **Exportar XLSX:** Permite descargar el historial completo en formato Excel.
-   **Eliminar:** Permite eliminar todos los registros de escaneo asociados a un código EAN o Serie específico.

---

## 6. Reportes

Sección dedicada a la visualización y exportación de datos consolidados.

### 6.1. Informe de Conteos (`/report`)

-   **Propósito:** Cruza la información de los conteos para identificar quién contó qué y dónde. Es fundamental para auditorías.
-   **Tabla Detallada:** Muestra cada artículo y qué usuario (y en qué zona) realizó el `Conteo 1`, `Conteo 2` y `Conteo 3`.
-   **Detección de Discrepancias:** Resalta visualmente los artículos que requieren un tercer conteo porque los dos primeros se realizaron en zonas diferentes.
-   **Exportar XLSX:** Permite descargar el informe completo.

### 6.2. Resumen por SKU/EAN (`/sku-summary`)

-   **Propósito:** Ofrece una vista agregada de las cantidades totales por producto, sin importar la zona.
-   **Tabla de Resumen:** Muestra una fila por cada SKU, con columnas para la cantidad total contada en el `Conteo 1`, `Conteo 2`, `Conteo 3` y un `Total Escaneado`.

### 6.3. Resumen por Zona (`/zone-summary`)

-   **Propósito:** Similar al resumen por SKU, pero agrupa las cantidades por zona.
-   **Tabla de Resumen:** Muestra una fila por cada Zona, con las cantidades totales para cada uno de los tres conteos y un total general para esa zona.

### 6.4. Resumen por SKU y Zona (`/sku-summary-by-zone`)

-   **Propósito:** Combina los dos resúmenes anteriores, ofreciendo el nivel de detalle más alto.
-   **Filtro por Zona:** El usuario puede seleccionar una zona específica (o todas) para ver el resumen de cantidades por SKU únicamente dentro de esa ubicación.
-   **Tabla Dinámica:** La tabla se actualiza para reflejar la selección del filtro, mostrando las cantidades por conteo para cada SKU en la zona elegida.

---

## 7. Gestión de Usuarios (Solo Administradores) (`/users`)

-   **Tabla de Usuarios:** Muestra una lista de todos los usuarios registrados con su nombre, email, empresa y rol (admin o user).
-   **Crear Usuario:** Permite crear nuevas cuentas de usuario, asignándoles un nombre, email, contraseña (con opción de auto-generación), empresa y rol.
-   **Editar y Eliminar:** Permite modificar los datos de un usuario existente o eliminar su cuenta.
