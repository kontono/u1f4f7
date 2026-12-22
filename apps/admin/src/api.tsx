import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import {
  type ApiClient,
  createApiClient,
  type SendRequest,
} from "./api-client.ts";
import { type Session, useSession } from "./session.tsx";

/** An answer from the API that isn't a success. Its message can be shown. */
export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const ApiContext = createContext<ApiClient | undefined>(undefined);

/** The admin API, called as the signed-in admin. */
export function useApi(): ApiClient {
  const api = use(ApiContext);
  if (!api) throw new Error("useApi needs an ApiProvider.");
  return api;
}

function createQueryClient() {
  const client: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Trying again helps with a lost connection, not a refused request.
        retry: (count, error) =>
          count < 2 && !(error instanceof ApiError && error.status < 500),
      },
    },
    // Anything saved can change what any screen shows, so load it again.
    mutationCache: new MutationCache({
      onSettled: () => client.invalidateQueries(),
    }),
  });
  return client;
}

/** Sends requests as whoever is signed in at the time. */
function createConnection(initialSession: Session) {
  let session = initialSession;

  const send: SendRequest = async (method, path, options) => {
    const token = await session.getToken();
    const response = await fetch(`/api${path}`, {
      method,
      signal: options?.signal,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(options?.body !== undefined && {
          "Content-Type": "application/json",
        }),
      },
      body: JSON.stringify(options?.body),
    });
    // Brings back the sign-in button.
    if (response.status === 401) await session.endSession();
    if (!response.ok) {
      const { message } = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      throw new ApiError(response.status, message ?? "Something went wrong.");
    }
    return response.status === 204 ? undefined : await response.json();
  };

  return {
    api: createApiClient(send),
    setSession(next: Session) {
      session = next;
    },
  };
}

/** Makes `useApi` and TanStack Query's hooks available. */
export function ApiProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const [client] = useState(createQueryClient);
  const [connection] = useState(() => createConnection(session));

  // Uploads can outlast a token, so they need the session as it is by then.
  useEffect(() => connection.setSession(session), [connection, session]);

  return (
    <ApiContext value={connection.api}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </ApiContext>
  );
}
