import { useEffect, useEffectEvent, useState } from "react";
import { useSession } from "./session.tsx";

export type ApiResult<T> =
  { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

/**
 * Loads JSON from the admin API as the signed-in admin. If the API no longer
 * accepts the session, this ends it, which brings back the sign-in button.
 */
export function useApi<T>(path: string): ApiResult<T> {
  const session = useSession();
  const [result, setResult] = useState<ApiResult<T>>({ status: "loading" });

  // An effect event, so renewing a token doesn't load everything again.
  const load = useEffectEvent(
    async (signal: AbortSignal): Promise<ApiResult<T>> => {
      const token = await session.getToken();
      const response = await fetch(`/api${path}`, {
        signal,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.status === 401 && !signal.aborted) {
        await session.endSession();
        return { status: "loading" };
      }
      if (!response.ok) throw new Error(`The API returned ${response.status}.`);
      return { status: "ready", data: (await response.json()) as T };
    },
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const show = (next: ApiResult<T>) => {
      if (!signal.aborted) setResult(next);
    };
    load(signal).then(show, (error: unknown) => {
      if (!signal.aborted) console.error(error);
      show({ status: "error" });
    });
    return () => controller.abort();
  }, [path]);

  return result;
}
