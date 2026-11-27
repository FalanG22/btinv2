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
