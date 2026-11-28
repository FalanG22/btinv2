

// Este archivo es un ejemplo conceptual y NO es funcional.
// Sirve para ilustrar cómo se podría estructurar la lógica para
// conectar y sincronizar datos desde una base de datos SQL Server.

"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/firebase-admin";
// Se necesitaría instalar una librería para conectar con SQL Server:
// npm install mssql
import sql from "mssql";

// --- Configuración de la Conexión (Guardada en variables de entorno) ---
const sqlConfig = {
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  server: process.env.SQL_SERVER_HOST || 'localhost', // El host de tu servidor SQL
  database: process.env.SQL_DATABASE,
  options: {
    encrypt: true, // Para Azure SQL, o si tu servidor lo requiere
    trustServerCertificate: false // Cambiar a true para desarrollo local si usas un certificado autofirmado
  }
};

/**
 * Server Action para sincronizar el maestro de series desde SQL Server.
 * Esta función se llamaría desde un botón en el frontend.
 */
export async function syncSeriesFromSqlServer() {
  try {
    // 1. Conectar a SQL Server
    console.log("Conectando a SQL Server...");
    await sql.connect(sqlConfig);
    console.log("Conexión exitosa.");

    // 2. Ejecutar la consulta para obtener los productos
    // AJUSTA ESTA CONSULTA a la estructura de tu tabla
    const result = await sql.query`SELECT CodigoSerie, SKU, Descripcion FROM TuTablaDeProductos WHERE Tipo = 'Serie'`;
    console.log(`Se encontraron ${result.recordset.length} registros en SQL Server.`);

    if (result.recordset.length === 0) {
      return { success: "No se encontraron nuevos registros de series en SQL Server." };
    }

    // 3. Preparar los datos para Firestore
    const productsToUpload = result.recordset.map(record => ({
      code: record.CodigoSerie,
      sku: record.SKU,
      description: record.Descripcion,
      type: 'serie', // Hardcodeado porque estamos sincronizando series
      createdAt: new Date().toISOString(),
    }));

    // 4. Escribir en Firestore usando un batch
    const db = await getDb();
    const batch = db.batch();
    const productsCollection = db.collection('products');
    let processedCount = 0;

    productsToUpload.forEach(product => {
      // Usar el código de serie como ID del documento para garantizar unicidad
      const productRef = productsCollection.doc(product.code);
      // set con { merge: true } para actualizar si ya existe, o crear si es nuevo
      batch.set(productRef, product, { merge: true });
      processedCount++;
    });

    // 5. Ejecutar el batch
    console.log(`Escribiendo ${processedCount} registros en Firestore...`);
    await batch.commit();
    console.log("Escritura en Firestore completada.");

    // 6. Revalidar la ruta para que el frontend vea los cambios
    revalidatePath("/articles-series");

    return { success: `${processedCount} artículos de serie sincronizados desde SQL Server.` };

  } catch (error: any) {
    console.error("Error durante la sincronización con SQL Server:", error);
    // Devuelve un mensaje de error detallado para depuración
    return { error: `No se pudo sincronizar: ${error.message}` };
  } finally {
    // Asegurarse de cerrar la conexión
    await sql.close();
    console.log("Conexión con SQL Server cerrada.");
  }
}

/**
 * --- COMPONENTE DE FRONTEND (EJEMPLO) ---
 * Este sería un botón que podrías poner en `src/app/articles-series/page.tsx`
 * 
 * import { syncSeriesFromSqlServer } from "@/lib/actions"; // (o donde sea que pongas la acción)
 * import { useTransition } from "react";
 * import { Button } from "@/components/ui/button";
 * import { useToast } from "@/hooks/use-toast";
 * 
 * function SyncSqlServerButton() {
 *   const [isPending, startTransition] = useTransition();
 *   const { toast } = useToast();
 * 
 *   const handleSync = () => {
 *     startTransition(async () => {
 *       const result = await syncSeriesFromSqlServer();
 *       if (result.error) {
 *         toast({ title: "Error de Sincronización", description: result.error, variant: "destructive" });
 *       } else {
 *         toast({ title: "Sincronización Exitosa", description: result.success });
 *       }
 *     });
 *   };
 * 
 *   return (
 *     <Button onClick={handleSync} disabled={isPending}>
 *       {isPending ? "Sincronizando..." : "Sincronizar desde SQL Server"}
 *     </Button>
 *   );
 * }
 */
