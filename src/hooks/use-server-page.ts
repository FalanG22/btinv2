"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ServerPage<T> = { rows: T[]; total: number; error?: string };
export type ServerPageQuery = { page: number; pageSize: number; search: string; filter?: string };

/**
 * Paginación en el servidor: pide solo la página visible. La búsqueda se envía con
 * 300 ms de espera y cambiar búsqueda o filtro vuelve a la página 1. Las respuestas
 * viejas (de una búsqueda anterior) se descartan.
 */
export function useServerPage<T>(
    fetchPage: ((q: ServerPageQuery) => Promise<ServerPage<T>>) | null,
    { pageSize = 15, filter }: { pageSize?: number; filter?: string } = {},
) {
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [rows, setRows] = useState<T[]>([]);
    const [total, setTotal] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const requestId = useRef(0);

    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
        return () => clearTimeout(t);
    }, [search]);

    useEffect(() => { setPage(1); }, [debouncedSearch, filter]);

    useEffect(() => {
        if (!fetchPage) return;
        const id = ++requestId.current;
        setIsLoading(true);
        fetchPage({ page, pageSize, search: debouncedSearch, filter })
            .then((r) => {
                if (id !== requestId.current) return;
                setRows(r.rows || []);
                setTotal(r.total || 0);
                setError(r.error || null);
            })
            .catch((e) => { if (id === requestId.current) setError(e.message); })
            .finally(() => { if (id === requestId.current) setIsLoading(false); });
    }, [fetchPage, page, pageSize, debouncedSearch, filter, reloadKey]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const reload = useCallback(() => setReloadKey((k) => k + 1), []);

    return { rows, total, page, setPage, totalPages, search, setSearch, debouncedSearch, isLoading, error, reload };
}
