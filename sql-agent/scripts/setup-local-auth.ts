// Crea la tabla user_credentials (si no existe) y genera una contraseña temporal
// para cada usuario que todavía no tenga credenciales. Es idempotente: los usuarios
// que ya tienen clave no se tocan. Las claves temporales se escriben SOLO en el CSV
// indicado (fuera del repo); en la base queda únicamente el hash bcrypt.
//
// Uso: npx ts-node --transpile-only scripts/setup-local-auth.ts [ruta-del-csv]
import dotenv from 'dotenv';
dotenv.config();
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import { getPool } from '../src/database';
import { CREATE_CREDENTIALS_TABLE } from '../src/local-auth';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const tempPassword = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const csvCell = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

(async () => {
    const out = process.argv[2] || 'C:/BTSCINV/usuarios-claves-temporales.csv';
    const pool = getPool();
    await pool.query(CREATE_CREDENTIALS_TABLE);
    console.log('[setup] Tabla user_credentials lista.');

    const [users]: any[] = await pool.query(
        `SELECT u.id, u.name, u.email, u.company, u.role FROM users u
         LEFT JOIN user_credentials c ON c.user_id = u.id
         WHERE c.user_id IS NULL ORDER BY u.company, u.name`);
    if (users.length === 0) {
        console.log('[setup] Todos los usuarios ya tienen credenciales. Nada que hacer.');
        process.exit(0);
    }

    const lines = ['nombre,email,empresa,rol,clave_temporal'];
    for (const u of users) {
        const pwd = tempPassword();
        const hash = await bcrypt.hash(pwd, 10);
        await pool.query('INSERT INTO user_credentials (user_id, password_hash, must_change_password) VALUES (?, ?, 1)', [u.id, hash]);
        lines.push([u.name, u.email, u.company, u.role, pwd].map(csvCell).join(','));
    }
    // Si el CSV ya existe, agregamos al final para no perder claves generadas antes.
    if (fs.existsSync(out)) fs.appendFileSync(out, '\r\n' + lines.slice(1).join('\r\n'), 'utf8');
    else fs.writeFileSync(out, '\uFEFF' + lines.join('\r\n'), 'utf8');
    console.log(`[setup] ${users.length} usuarios con clave temporal. CSV: ${out}`);
    process.exit(0);
})().catch((e) => { console.error('[setup] ERROR:', e.message); process.exit(1); });
