"use server";

// Autenticación local: valida contra MySQL a través del agente y guarda la sesión
// en una cookie httpOnly firmada (HMAC-SHA256 con AUTH_SECRET).
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "crypto";

export type SessionUser = {
    id: string;
    name: string;
    email: string;
    company: "BT" | "SC" | "CM";
    role: "admin" | "user" | "Etiquetas";
    mustChangePassword: boolean;
};

const COOKIE_NAME = "btsc_session";
const SESSION_DAYS = 7;

function secret() {
    const s = process.env.AUTH_SECRET;
    if (!s || s.length < 32) throw new Error("Falta AUTH_SECRET (mínimo 32 caracteres) en .env.local.");
    return s;
}

function sign(payload: object) {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const mac = createHmac("sha256", secret()).update(body).digest("base64url");
    return `${body}.${mac}`;
}

function verify(token: string | undefined): { uid: string; exp: number } | null {
    if (!token) return null;
    const [body, mac] = token.split(".");
    if (!body || !mac) return null;
    const expected = createHmac("sha256", secret()).update(body).digest();
    const given = Buffer.from(mac, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
        const data = JSON.parse(Buffer.from(body, "base64url").toString());
        if (!data.uid || typeof data.exp !== "number" || data.exp < Date.now()) return null;
        return data;
    } catch {
        return null;
    }
}

async function agent(endpoint: string, init: RequestInit = {}) {
    const url = process.env.API_AGENT_URL, token = process.env.API_AGENT_TOKEN;
    if (!url || !token) throw new Error("Configuración de API incompleta.");
    const res = await fetch(`${url}${endpoint}`, {
        ...init,
        cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init.headers },
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
}

function toSessionUser(d: any): SessionUser {
    return { id: d.id, name: d.name, email: d.email, company: d.company, role: d.role, mustChangePassword: !!d.mustChangePassword };
}

function setSessionCookie(uid: string) {
    const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
    cookies().set(COOKIE_NAME, sign({ uid, exp }), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production" && process.env.AUTH_COOKIE_INSECURE !== "1",
        path: "/",
        expires: new Date(exp),
    });
}

export async function login(email: string, password: string): Promise<{ user?: SessionUser; error?: string }> {
    try {
        const r = await agent("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
        if (!r.ok) return { error: r.data?.message || "No se pudo iniciar sesión." };
        const user = toSessionUser(r.data);
        setSessionCookie(user.id);
        return { user };
    } catch (e: any) {
        return { error: `No se pudo conectar con el servidor: ${e.message}` };
    }
}

export async function logout() {
    cookies().delete(COOKIE_NAME);
}

/** Devuelve el usuario de la sesión actual (datos frescos de MySQL) o null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
    const session = verify(cookies().get(COOKIE_NAME)?.value);
    if (!session) return null;
    try {
        const r = await agent(`/api/auth/user/${encodeURIComponent(session.uid)}`);
        if (r.status === 404) {
            // El usuario ya no existe. Borrar la cookie solo se puede desde una acción;
            // desde el layout (render en servidor) se ignora y se responde "sin sesión".
            try { cookies().delete(COOKIE_NAME); } catch { /* render de servidor */ }
            return null;
        }
        if (!r.ok) throw new Error(r.data?.message || `Error ${r.status}`);
        return toSessionUser(r.data);
    } catch (e: any) {
        // Sin conexión con el agente no podemos validar el usuario.
        console.error("[auth] getCurrentUser:", e.message);
        throw new Error("No se pudo verificar la sesión con el servidor.");
    }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<{ success?: string; error?: string }> {
    const session = verify(cookies().get(COOKIE_NAME)?.value);
    if (!session) return { error: "La sesión expiró. Volvé a iniciar sesión." };
    try {
        const r = await agent("/api/auth/change-password", {
            method: "POST",
            body: JSON.stringify({ userId: session.uid, currentPassword, newPassword }),
        });
        if (!r.ok) return { error: r.data?.message || "No se pudo cambiar la contraseña." };
        return { success: "Contraseña actualizada." };
    } catch (e: any) {
        return { error: `No se pudo conectar con el servidor: ${e.message}` };
    }
}
