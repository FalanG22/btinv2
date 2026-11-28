"use client";

// Sesión local (reemplaza Firebase Auth + el perfil en Firestore).
// Mantiene la misma API que usaban las páginas (useUser, useDoc(doc(useFirestore(), 'users', uid)), etc.)
// para no tener que reescribir cada pantalla. El perfil sale de MySQL vía src/lib/auth.ts.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getCurrentUser, logout as logoutAction, type SessionUser } from "@/lib/auth";

export type { SessionUser };

/** Objeto "usuario" compatible con lo que las páginas leían de Firebase (uid, email, displayName...). */
export type AppUser = SessionUser & {
    uid: string;
    displayName: string;
    emailVerified: boolean;
    providerData: never[];
    getIdToken: (forceRefresh?: boolean) => Promise<string>;
};

type AuthState = {
    user: AppUser | null;
    isUserLoading: boolean;
    userError: Error | null;
    refresh: () => Promise<AppUser | null>;
    signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | undefined>(undefined);

const PUBLIC_PATHS = ["/login"];
const CHANGE_PASSWORD_PATH = "/change-password";

function toAppUser(u: SessionUser): AppUser {
    return { ...u, uid: u.id, displayName: u.name, emailVerified: true, providerData: [], getIdToken: async () => "" };
}

/**
 * `initialUser` lo resuelve el layout en el servidor (con la cookie), así la página no espera
 * un viaje extra al servidor antes de empezar a pedir sus datos. `undefined` = resolver en el cliente.
 */
export function AuthProvider({ children, initialUser }: { children: React.ReactNode; initialUser?: SessionUser | null }) {
    const router = useRouter();
    const pathname = usePathname();
    const [state, setState] = useState<{ user: AppUser | null; isUserLoading: boolean; userError: Error | null }>(() =>
        initialUser === undefined
            ? { user: null, isUserLoading: true, userError: null }
            : { user: initialUser ? toAppUser(initialUser) : null, isUserLoading: false, userError: null },
    );

    const refresh = useCallback(async () => {
        try {
            const u = await getCurrentUser();
            const user = u ? toAppUser(u) : null;
            setState({ user, isUserLoading: false, userError: null });
            return user;
        } catch (e: any) {
            setState({ user: null, isUserLoading: false, userError: e });
            return null;
        }
    }, []);

    const signOut = useCallback(async () => {
        await logoutAction();
        setState({ user: null, isUserLoading: false, userError: null });
        router.replace("/login");
    }, [router]);

    useEffect(() => {
        if (initialUser === undefined) refresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refresh]);

    // Redirecciones: sin sesión -> /login; clave temporal -> /change-password.
    useEffect(() => {
        if (state.isUserLoading) return;
        if (!state.user && !PUBLIC_PATHS.includes(pathname) && pathname !== "/") {
            router.replace("/login");
        } else if (state.user?.mustChangePassword && pathname !== CHANGE_PASSWORD_PATH) {
            router.replace(CHANGE_PASSWORD_PATH);
        }
    }, [state.user, state.isUserLoading, pathname, router]);

    const value = useMemo(() => ({ ...state, refresh, signOut }), [state, refresh, signOut]);
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function useAuthContext(): AuthState {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useUser/useAuth deben usarse dentro de <AuthProvider>.");
    return ctx;
}

export function useUser() {
    const { user, isUserLoading, userError } = useAuthContext();
    return { user, isUserLoading, userError };
}

export function useSession() {
    return useAuthContext();
}

/** Compatibilidad con el antiguo `useAuth()` de Firebase: auth.currentUser, auth.signOut(). */
export function useAuth() {
    const { user, signOut } = useAuthContext();
    return useMemo(() => ({ currentUser: user, signOut, app: LOCAL_DB }), [user, signOut]);
}

// --- Compatibilidad con el acceso al perfil que antes estaba en Firestore ---
// Las páginas hacen: useDoc(useMemoFirebase(() => doc(useFirestore(), 'users', user.uid), [user]))
// Ahora `doc` sólo describe la referencia y useDoc devuelve el perfil de la sesión.

const LOCAL_DB = Object.freeze({ type: "local" as const });
export type LocalDb = typeof LOCAL_DB;
export type DocRef = { collection: string; id: string; path: string };

/** No es un hook de React: devuelve una constante (se llama dentro de useMemo en varias páginas). */
export function useFirestore(): LocalDb {
    return LOCAL_DB;
}

export function getFirestore(_app?: unknown): LocalDb {
    return LOCAL_DB;
}

export function doc(_db: LocalDb, collection: string, id: string): DocRef {
    return { collection, id, path: `${collection}/${id}` };
}

export function useMemoFirebase<T>(factory: () => T, deps: React.DependencyList): T {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(factory, deps);
}

export function useDoc<T = any>(ref: DocRef | null | undefined): { data: (T & { id: string }) | null; isLoading: boolean; error: Error | null } {
    const { user, isUserLoading, userError } = useAuthContext();
    if (!ref) return { data: null, isLoading: isUserLoading, error: null };
    if (ref.collection === "users" && user && ref.id === user.uid) {
        return { data: user as unknown as T & { id: string }, isLoading: false, error: null };
    }
    if (ref.collection !== "users") {
        console.warn(`[auth] useDoc('${ref.path}') no está soportado sin Firestore.`);
    }
    return { data: null, isLoading: isUserLoading, error: userError };
}
