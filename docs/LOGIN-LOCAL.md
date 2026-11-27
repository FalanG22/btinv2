# Login local (sin Firebase)

La app ya no usa Firebase Auth ni Firestore. El inicio de sesión valida contra MySQL
(base `inventario`) a través del agente SQL.

## Cómo funciona

- **Credenciales**: la tabla `user_credentials` en la base `inventario` guarda solo el hash
  bcrypt de la contraseña de cada usuario de `users`, más el flag `must_change_password`.
- **Sesión**: `src/lib/auth.ts` (server actions) llama al agente (`/api/auth/*`) y guarda
  una cookie httpOnly `btsc_session` firmada con `AUTH_SECRET` (en `.env.local`), válida 7 días.
- **Cliente**: `src/auth/index.tsx` (`AuthProvider`, `useUser`, `useDoc`, `useAuth`...)
  mantiene la misma API que usaban las páginas con Firebase. Sin sesión redirige a `/login`
  y, con clave temporal, a `/change-password`.
- **Usuarios**: alta, edición (con reseteo opcional de clave) y baja desde *Gestión de
  Usuarios*. Cuando un admin asigna o resetea una clave, el usuario debe cambiarla al entrar.
  Ya no existe el alta automática al loguearse con un email desconocido.

## Variables

`.env.local` de la app:

```
API_AGENT_URL="http://localhost:3050"
API_AGENT_TOKEN="..."   # igual a API_SECRET_TOKEN del agente
AUTH_SECRET="..."       # 32+ caracteres aleatorios
```

## Agente

El agente con las rutas de login está en `C:\BTSCINV\sql-agent-local` (`src/local-auth.ts`).
`npm run setup-auth` crea la tabla y genera claves temporales para los usuarios que no
tengan credenciales (las escribe en `C:\BTSCINV\usuarios-claves-temporales.csv`).
