# APK de colectoras (Zebra TC20)

App Capacitor + React. Funciona sin red: maestro de productos en SQLite, lecturas en una cola local que se envía sola.
Plan completo: ver el documento "Plan: APK de escaneo para colectoras (Capacitor)".

## Qué hay

| Carpeta | Contenido |
|---|---|
| `src/core/` | Lógica sin dependencias de Capacitor (se prueba con `npm test`): sincronización del maestro por delta, cola de envío, reglas de lectura. |
| `src/core/sqliteStore.ts` | Almacenamiento SQLite nativo (`@capacitor-community/sqlite`). |
| `src/ui/` | Pantallas: login, inicio, escanear series / EAN / MP, consultar código, pendientes, maestro, ajustes. |
| `android/` | Proyecto Android generado por Capacitor + `DataWedgePlugin.java` (lector de la TC20) + `network_security_config.xml`. |
| `../src/lib/label.ts` | Lectura del QR de la etiqueta (`EAN%lote%%serie`), compartida con la web. |

## Orden para ponerlo en marcha

1. **MySQL** (fuera del horario de uso, con backup): desde `sql-agent/`
   `npx ts-node --transpile-only scripts/migrate-mobile.ts` (simulacro, no cambia nada) y luego con `--apply`.
2. **Agente y app web**: desplegar como siempre (`deploy/deploy-wms.ps1`). En `.env.local` de la app se puede definir
   `MOBILE_AUTH_SECRET` (mínimo 32 caracteres); si no está, se usa `AUTH_SECRET`.
3. **APK**: en una PC con Android Studio (SDK 35), **JDK 21** (Capacitor 7; el JDK 17 falla con "invalid source release: 21", sirve el que trae Android Studio en `jbr`) y Node 20+. Para un APK de prueba sin firmar: `cd mobile\android; .\gradlew.bat assembleDebug` (sale en `app\build\outputs\apk\debug\app-debug.apk`). Si Gradle dice "Unable to establish loopback connection", definir `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<carpeta propia>`.
   Pasos con Android Studio:
   ```
   cd mobile
   npm install
   npm run cap:sync         # compila la web y la copia al proyecto Android
   npx cap open android     # Build > Generate Signed Bundle / APK > APK
   ```
   La clave de firma (`.jks`) se guarda fuera del repo y con copia de respaldo: si se pierde no se puede actualizar la app ya instalada.
4. Instalar el APK en la TC20 (cable o `adb install`). Al abrirla por primera vez crea sola el perfil `BTSCINV` de DataWedge.

## Red

- HTTP en claro permitido **solo** hacia `192.168.171.185` (`android/app/src/main/res/xml/network_security_config.xml`).
  Si cambia la IP, o se pasa a HTTPS, hay que editar ese archivo y publicar una versión nueva.
- La dirección del servidor se puede cambiar en Ajustes, pero tiene que ser una que el archivo anterior permita.

## Pendiente (no incluido todavía)

- Sesiones compartidas entre equipos (`count_sessions`, ver lecturas de otros) y la vista de supervisión en la web.
- Carga inicial por archivo SQLite armado en el servidor (hoy el primer sync baja el maestro por páginas de 5.000 vía `/api/m/master/changes`).
- Autoactualización de la APK, HTTPS interno y pantalla web de equipos (revocar).
- Probado: lógica de `src/core` (16 pruebas) y parser de QR. **No probado**: el plugin DataWedge y SQLite en una TC20 real, ni las rutas contra MySQL.

## Publicar una versión firmada

`.\gradlew.bat assembleRelease "-PappVersionCode=2" "-PappVersionName=0.2.0"` (las comillas dobles son necesarias en gradlew.bat) con `android/keystore.properties` presente. Subir siempre `appVersionCode`. Luego copiar el APK a `~/btscinv/apk/btscinv-colectora.apk` en el servidor y actualizar `latest.json` (ver `SERVIDOR.md`).

## Novedades 0.2.0

- Menú principal con íconos y colores, y barra de progreso con porcentaje al actualizar el maestro (el porcentaje necesita el agente nuevo; con el viejo se ve el avance sin porcentaje).
- Permiso de cámara: se pide solo al entrar a leer; si está denegado, aparece un aviso con botones "Permitir" y "Ajustes". El `AndroidManifest.xml` ahora declara `CAMERA` (sin eso Android nunca mostraba el diálogo).
- La app ya no queda debajo de la barra de estado (`adjustMarginsForEdgeToEdge: 'force'`).
- Guardado del maestro por sentencias de 200 filas: mucho más rápido en el celular.
