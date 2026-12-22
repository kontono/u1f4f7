import { WebStorageStateStore } from "oidc-client-ts";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AuthProvider,
  type AuthProviderProps,
  hasAuthParams,
  useAuth,
} from "react-oidc-context";

/** Written at deploy time by `infra/lib/admin-app.ts`. */
export interface AuthConfig {
  /** Address that issues the tokens. */
  authority: string;
  clientId: string;
  /** Address of the sign-in page. */
  signInUrl: string;
}

export interface Session {
  status: "loading" | "signedOut" | "signedIn" | "error";
  /** Absent during local development, which has no sign-in. */
  email?: string;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Leaves for a page that adds a passkey, then comes back. */
  addPasskey(): void;
  /** Came back from that page without a passkey: the sign-in was too old. */
  passkeyRefused?: boolean;
  /** A valid access token, renewed if needed, or undefined if there is none. */
  getToken(): Promise<string | undefined>;
  /** Forgets a session that the server no longer accepts. */
  endSession(): Promise<void>;
}

const CALLBACK_PATH = "/auth/callback";
const PASSKEY_ADDED_PATH = "/auth/passkey-added";

const nothing = async () => {};
const LOCAL_SESSION: Session = {
  status: "signedIn",
  signIn: nothing,
  signOut: nothing,
  addPasskey: () => {},
  getToken: async () => undefined,
  endSession: nothing,
};

const SessionContext = createContext<Session | undefined>(undefined);

/** Who is signed in, and how to sign in or out. */
export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider.");
  return session;
}

/** Makes `useSession` available. Without a config, there is no sign-in. */
export function SessionProvider({
  config,
  children,
}: {
  config?: AuthConfig;
  children: ReactNode;
}) {
  if (!config) {
    return <SessionContext value={LOCAL_SESSION}>{children}</SessionContext>;
  }
  return (
    <AuthProvider {...providerProps(config)}>
      <CognitoSession config={config}>{children}</CognitoSession>
    </AuthProvider>
  );
}

const showHomeAddress = () => window.history.replaceState(null, "", "/");

const providerProps = (config: AuthConfig): AuthProviderProps => ({
  authority: config.authority,
  client_id: config.clientId,
  redirect_uri: window.location.origin + CALLBACK_PATH,
  scope: "openid email",
  // Forget the session when the tab closes.
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  // Remove the sign-in code from the address.
  onSigninCallback: showHomeAddress,
});

/** Adds what Cognito does differently from the OpenID Connect standard. */
function CognitoSession({
  config,
  children,
}: {
  config: AuthConfig;
  children: ReactNode;
}) {
  const auth = useAuth();
  const [passkeyRefused] = useState(() => {
    const { pathname, search } = window.location;
    const result = new URLSearchParams(search).get("result");
    return pathname === PASSKEY_ADDED_PATH && result === "invalid_session";
  });

  useEffect(() => {
    const { pathname } = window.location;
    if (pathname === PASSKEY_ADDED_PATH && !hasAuthParams()) showHomeAddress();
  }, []);

  const session = useMemo((): Session => {
    const { origin } = window.location;
    const leaveFor = (path: string, query: Record<string, string>) => {
      const params = new URLSearchParams({
        client_id: config.clientId,
        ...query,
      });
      window.location.assign(`${config.signInUrl}${path}?${params}`);
    };

    return {
      status: statusOf(auth),
      email: auth.user?.profile.email,
      passkeyRefused,
      signIn: () => auth.signinRedirect(),
      async signOut() {
        // Carry on if this fails, so signing out always works.
        await auth.revokeTokens(["refresh_token"]).catch(() => {});
        await auth.removeUser();
        // Also end the session on the sign-in page itself.
        leaveFor("/logout", { logout_uri: origin });
      },
      addPasskey: () =>
        leaveFor("/passkeys/add", {
          redirect_uri: origin + PASSKEY_ADDED_PATH,
        }),
      async getToken() {
        // Tokens are renewed on a timer, which misses its turn while the
        // computer is asleep.
        const user = auth.user?.expired ? await auth.signinSilent() : auth.user;
        return user?.access_token;
      },
      endSession: () => auth.removeUser(),
    };
  }, [auth, config, passkeyRefused]);

  return <SessionContext value={session}>{children}</SessionContext>;
}

function statusOf(auth: ReturnType<typeof useAuth>): Session["status"] {
  // An expired user still counts: `getToken` renews it, or the API refuses it.
  if (auth.user) return "signedIn";
  if (auth.isLoading) return "loading";
  const renewalFailed =
    auth.error?.source === "signinSilent" ||
    auth.error?.source === "renewSilent";
  return auth.error && !renewalFailed ? "error" : "signedOut";
}
