// Autenticación local contra MySQL (reemplaza Firebase Auth).
// Las contraseñas se guardan como hash bcrypt en la tabla `user_credentials`.
import express from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { getPool } from './database';

const BCRYPT_ROUNDS = 10;
const MIN_PASSWORD = 6;

export const CREATE_CREDENTIALS_TABLE = `
CREATE TABLE IF NOT EXISTS user_credentials (
  user_id varchar(255) NOT NULL,
  password_hash varchar(255) NOT NULL,
  must_change_password tinyint(1) NOT NULL DEFAULT 1,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_credentials_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

function publicUser(row: any) {
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        company: row.company,
        role: row.role,
        createdAt: row.createdAt,
        mustChangePassword: row.must_change_password === undefined ? undefined : !!row.must_change_password,
    };
}

export function registerLocalAuthRoutes(app: express.Express) {
    // --- Sesión ---
    app.post('/api/auth/login', async (req, res) => {
        const { email, password } = req.body || {};
        if (!email || !password) return res.status(400).json({ message: 'Email y contraseña son requeridos.' });
        try {
            const [rows]: any[] = await getPool().query(
                `SELECT u.*, c.password_hash, c.must_change_password
                 FROM users u LEFT JOIN user_credentials c ON c.user_id = u.id
                 WHERE LOWER(u.email) = ?`, [String(email).trim().toLowerCase()]);
            const row = rows[0];
            const ok = row && row.password_hash && await bcrypt.compare(String(password), row.password_hash);
            if (!ok) return res.status(401).json({ message: 'Email o contraseña incorrectos.' });
            res.json(publicUser(row));
        } catch (e: any) {
            console.error('Error en /api/auth/login:', e);
            res.status(500).json({ message: `Error al iniciar sesión: ${e.message}` });
        }
    });

    app.get('/api/auth/user/:id', async (req, res) => {
        try {
            const [rows]: any[] = await getPool().query(
                `SELECT u.*, c.must_change_password FROM users u
                 LEFT JOIN user_credentials c ON c.user_id = u.id WHERE u.id = ?`, [req.params.id]);
            if (!rows[0]) return res.status(404).json({ message: 'Usuario no encontrado.' });
            res.json(publicUser(rows[0]));
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener el usuario: ${e.message}` });
        }
    });

    app.post('/api/auth/change-password', async (req, res) => {
        const { userId, currentPassword, newPassword } = req.body || {};
        if (!userId || !currentPassword || !newPassword) return res.status(400).json({ message: 'Faltan datos.' });
        if (String(newPassword).length < MIN_PASSWORD) return res.status(400).json({ message: `La nueva contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` });
        try {
            const pool = getPool();
            const [rows]: any[] = await pool.query('SELECT password_hash FROM user_credentials WHERE user_id = ?', [userId]);
            if (!rows[0] || !(await bcrypt.compare(String(currentPassword), rows[0].password_hash))) {
                return res.status(401).json({ message: 'La contraseña actual no es correcta.' });
            }
            if (currentPassword === newPassword) return res.status(400).json({ message: 'La nueva contraseña debe ser distinta de la actual.' });
            const hash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
            await pool.query('UPDATE user_credentials SET password_hash = ?, must_change_password = 0 WHERE user_id = ?', [hash, userId]);
            res.json({ message: 'Contraseña actualizada.' });
        } catch (e: any) {
            res.status(500).json({ message: `Error al cambiar la contraseña: ${e.message}` });
        }
    });

    // --- Gestión de usuarios (solo MySQL) ---
    app.post('/api/users/sync', async (req, res) => {
        // Antes sincronizaba Firebase -> MySQL/Firestore. Con login local el usuario ya vive en MySQL.
        res.json({ message: 'Sin cambios: los usuarios se gestionan localmente.' });
    });

    app.post('/api/users/bulk-sync', async (req, res) => {
        res.json({ message: 'Los usuarios ya se gestionan localmente en MySQL; no hay nada que sincronizar desde Firebase.' });
    });

    app.post('/api/users/create', async (req, res) => {
        const { name, email, password, company, role } = req.body || {};
        if (!name || !email || !password || !company || !role) return res.status(400).json({ message: 'Todos los campos son requeridos.' });
        if (String(password).length < MIN_PASSWORD) return res.status(400).json({ message: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` });
        const conn = await getPool().getConnection();
        try {
            await conn.beginTransaction();
            const id = randomUUID();
            await conn.query('INSERT INTO users (id, name, email, company, role) VALUES (?, ?, ?, ?, ?)',
                [id, name, String(email).trim().toLowerCase(), company, role]);
            const hash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
            // La clave la eligió un administrador: el usuario debe cambiarla al ingresar.
            await conn.query('INSERT INTO user_credentials (user_id, password_hash, must_change_password) VALUES (?, ?, 1)', [id, hash]);
            await conn.commit();
            res.status(201).json({ message: `Usuario "${name}" creado exitosamente.`, id });
        } catch (e: any) {
            await conn.rollback();
            if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'El correo electrónico ya está en uso.' });
            res.status(500).json({ message: `Error al crear el usuario: ${e.message}` });
        } finally {
            conn.release();
        }
    });

    app.put('/api/users/:id', async (req, res) => {
        const { name, email, company, role, password } = req.body || {};
        if (!name || !email || !company || !role) return res.status(400).json({ message: 'Todos los campos son requeridos.' });
        if (password && String(password).length < MIN_PASSWORD) return res.status(400).json({ message: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` });
        try {
            const pool = getPool();
            const [r]: any = await pool.query('UPDATE users SET name = ?, email = ?, company = ?, role = ? WHERE id = ?',
                [name, String(email).trim().toLowerCase(), company, role, req.params.id]);
            if (r.affectedRows === 0) return res.status(404).json({ message: 'Usuario no encontrado.' });
            if (password) {
                const hash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
                await pool.query(
                    `INSERT INTO user_credentials (user_id, password_hash, must_change_password) VALUES (?, ?, 1)
                     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), must_change_password = 1`,
                    [req.params.id, hash]);
            }
            res.json({ message: 'Usuario actualizado.' });
        } catch (e: any) {
            if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'El correo electrónico ya está en uso.' });
            res.status(500).json({ message: `Error al actualizar el usuario: ${e.message}` });
        }
    });

    app.delete('/api/users/:id', async (req, res) => {
        try {
            const [r]: any = await getPool().query('DELETE FROM users WHERE id = ?', [req.params.id]);
            if (r.affectedRows === 0) return res.status(404).json({ message: 'Usuario no encontrado.' });
            res.json({ message: 'Usuario eliminado.' });
        } catch (e: any) {
            if (e.code === 'ER_ROW_IS_REFERENCED_2') return res.status(409).json({ message: 'No se puede eliminar: el usuario tiene registros asociados.' });
            res.status(500).json({ message: `Error al eliminar el usuario: ${e.message}` });
        }
    });
}
