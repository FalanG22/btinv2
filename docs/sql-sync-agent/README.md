# Agente de Sincronización MySQL para ZoneScan

Este es un micro-servicio de Node.js/Express diseñado para actuar como un "puente" seguro entre tu aplicación en la nube de ZoneScan y tu base de datos MySQL que reside en una red local privada (gestionada por aaPanel o cualquier otro medio).

## Propósito

La aplicación principal de ZoneScan (alojada en la nube) no puede acceder directamente a una base de datos que no está expuesta a internet. Este agente soluciona ese problema de forma segura:

1.  **Se ejecuta dentro de tu red local**, donde sí tiene acceso a tu servidor MySQL.
2.  **Expone una API REST segura** a internet para manejar todas las operaciones de la base de datos (CRUD de usuarios, zonas, productos, escaneos y reportería).
3.  **Requiere un token de seguridad (API Key)** para que solo tu aplicación ZoneScan pueda solicitarle datos.
4.  **Se conecta a Firebase Admin** para realizar tareas avanzadas como la sincronización de usuarios.
5.  Cuando recibe una solicitud válida, consulta tu base de datos MySQL y devuelve los datos en formato JSON.

**Resultado:** Tu base de datos MySQL permanece completamente segura y aislada, и toda la interacción de datos se realiza a través de un canal controlado y autenticado.

---

## Requisitos

-   Node.js (v18 o superior)
-   npm (normalmente se instala con Node.js)
-   Acceso de red desde donde ejecutes este agente hasta tu servidor MySQL.

---

## 1. Instalación

En el servidor donde vayas a ejecutar este agente (puede ser el mismo donde tienes aaPanel), clona o copia esta carpeta, abre una terminal en ella y ejecuta:

```bash
npm install
```

Esto descargará todas las dependencias necesarias (Express, mysql2, etc.).

---

## 2. Configuración del `.env`

Este es el paso más importante. Debes configurar las variables de entorno para que el agente sepa cómo conectarse a tus servicios.

1.  **Renombra el archivo de ejemplo:**
    Renombra el archivo `.env.example` a `.env`.

2.  **Edita el archivo `.env`:**
    Abre el nuevo archivo `.env` y rellena los valores. Se verá así:

    ```dotenv
    # --- Configuración del Servidor del Agente ---
    PORT=3050
    API_SECRET_TOKEN="tu-token-super-secreto-aqui"

    # --- Configuración de la Base de Datos MySQL ---
    DB_HOST="127.0.0.1"
    DB_USER="tu_usuario_mysql"
    DB_PASSWORD="tu_contraseña_mysql"
    DB_DATABASE="nombre_de_tu_base_de_datos"
    DB_PORT=3306
    
    # --- Configuración de Firebase Admin (OBLIGATORIO) ---
    # Obtén estos valores desde Firebase Console > Configuración del proyecto > Cuentas de servicio > Generar nueva clave privada.
    FIREBASE_PROJECT_ID="tu-firebase-project-id"
    FIREBASE_CLIENT_EMAIL="firebase-adminsdk-xxxxx@tu-proyecto.iam.gserviceaccount.com"
    # Asegúrate de encerrar la clave entre comillas para manejar los saltos de línea.
    FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

    # --- Configuración de Autenticación (para simular Firebase Auth) ---
    ADMIN_UID="admin_user_id_placeholder"
    ```

    -   `API_SECRET_TOKEN`: Genera una clave segura. Puedes usar un generador de contraseñas online.
    -   `DB_*`: Rellena estas variables con las credenciales y detalles de conexión de tu base de datos MySQL.
    -   `FIREBASE_*`: **Son obligatorias.** Rellena estas variables con los datos de tu cuenta de servicio de Firebase.

---

## 3. Estructura de la Base de Datos (SQL)

El agente espera que existan las siguientes tablas en tu base de datos. Aquí tienes los scripts `CREATE TABLE` para empezar.

```sql
-- Ejecuta estos scripts en tu base de datos MySQL

CREATE TABLE `users` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `email` varchar(255) NOT NULL,
  `company` enum('BT','SC','CM') NOT NULL,
  `role` enum('admin','user','Etiquetas') NOT NULL DEFAULT 'user',
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `zones` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text,
  `company` enum('BT','SC','CM') NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name_company` (`name`,`company`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `products` (
  `code` varchar(255) NOT NULL,
  `sku` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `type` enum('ean','serie') NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `scans_ean` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `ean` varchar(255) NOT NULL,
  `quantity` decimal(10,3) NOT NULL,
  `zoneId` varchar(255) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `countNumber` int(11) NOT NULL,
  `syncDate` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sessionId` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ean` (`ean`),
  KEY `zoneId` (`zoneId`),
  KEY `userId` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `scans_series` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `serial` varchar(255) NOT NULL,
  `zoneId` varchar(255) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `countNumber` int(11) NOT NULL,
  `scannedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `serial_count_zone` (`serial`,`countNumber`,`zoneId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Tablas para el archivado de inventarios
CREATE TABLE `inventories` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `company` enum('BT','SC','CM') NOT NULL,
  `archivedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `archivedBy` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `archived_scans_ean` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `inventoryId` varchar(255) NOT NULL,
  `ean` varchar(255) NOT NULL,
  `quantity` decimal(10,3) NOT NULL,
  `zoneId` varchar(255) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `countNumber` int(11) NOT NULL,
  `syncDate` timestamp NOT NULL,
  `sessionId` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `inventoryId` (`inventoryId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `archived_scans_series` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `inventoryId` varchar(255) NOT NULL,
  `serial` varchar(255) NOT NULL,
  `zoneId` varchar(255) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `countNumber` int(11) NOT NULL,
  `scannedAt` timestamp NOT NULL,
  PRIMARY KEY (`id`),
  KEY `inventoryId` (`inventoryId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

---

## 4. Ejecución del Agente

Una vez instalado y configurado, puedes iniciar el agente.

### Para desarrollo:
```bash
npm run dev
```

### Para producción:
Primero, compila el código:
```bash
npm run build
```
Luego, inicia el servidor (idealmente con PM2):
```bash
npm start
# O con PM2
# pm2 start dist/index.js --name "zonescan-agent"
```

El servidor ahora estará escuchando en el puerto que definiste.

---

## 5. Configurar la Aplicación Next.js

En tu aplicación principal de ZoneScan (la de Next.js), debes tener un archivo `.env.local` con las siguientes variables:

```dotenv
# .env.local

# URL pública de tu servidor donde se ejecuta el agente.
API_AGENT_URL="http://<tu_ip_publica>:<puerto_del_agente>"

# El mismo token secreto que definiste en el archivo .env del agente.
API_AGENT_TOKEN="tu-token-super-secreto-aqui"
```

Con estos pasos, tu aplicación ZoneScan estará completamente migrada para usar tu base de datos MySQL a través del agente intermedio.
