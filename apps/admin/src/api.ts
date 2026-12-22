import type { Session } from "./auth.ts";

/** Thrown when the API no longer accepts the session. */
export class SignedOutError extends Error {
  override name = "SignedOutError";
}

/** Calls the admin API as the signed-in admin and returns its JSON. */
export async function callApi<T>(
  session: Session,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await session.getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`/api${path}`, { ...init, headers });
  if (response.status === 401) throw new SignedOutError("Session ended.");
  if (!response.ok) throw new Error(`The API returned ${response.status}.`);
  return (await response.json()) as T;
}
