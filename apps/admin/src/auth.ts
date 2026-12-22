import { UserManager, WebStorageStateStore } from "oidc-client-ts";

/** Written at deploy time by `infra/lib/admin-app.ts`. */
export interface AuthConfig {
  /** Address that issues the tokens. */
  authority: string;
  clientId: string;
  /** Address of the sign-in page. */
  signInUrl: string;
}

export interface Session {
  /** Absent during local development, which has no sign-in. */
  email?: string;
  /** A valid access token, or undefined if the session has ended. */
  getToken(): Promise<string | undefined>;
  /** Leaves for a page that adds a passkey, then comes back. */
  addPasskey(): void;
  signOut(): Promise<void>;
}

export type AuthState =
  | { status: "signedIn"; session: Session }
  | { status: "signedOut"; signIn(): Promise<void> };

const CALLBACK_PATH = "/auth/callback";
const PASSKEY_ADDED_PATH = "/auth/passkey-added";

/**
 * Works out whether someone is signed in, and finishes signing in if they
 * have just come back from the sign-in page. Call it once per page load: the
 * code in the callback address only works once.
 */
export async function startAuth(config?: AuthConfig): Promise<AuthState> {
  if (!config) {
    return {
      status: "signedIn",
      session: {
        getToken: async () => undefined,
        addPasskey: () => {},
        signOut: async () => {},
      },
    };
  }

  const { origin, pathname } = window.location;
  const manager = new UserManager({
    authority: config.authority,
    client_id: config.clientId,
    redirect_uri: origin + CALLBACK_PATH,
    scope: "openid email",
    // Forget the session when the tab closes.
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  });

  if (pathname === CALLBACK_PATH) {
    try {
      await manager.signinCallback();
    } finally {
      // Remove the code from the address, even if it didn't work.
      window.history.replaceState(null, "", "/");
    }
  }

  if (pathname === PASSKEY_ADDED_PATH) {
    window.history.replaceState(null, "", "/");
  }

  const currentUser = async () => {
    const user = await manager.getUser();
    if (!user?.expired) return user;
    return manager.signinSilent().catch(() => null);
  };

  const user = await currentUser();
  if (!user) {
    await manager.removeUser();
    return { status: "signedOut", signIn: () => manager.signinRedirect() };
  }
  return {
    status: "signedIn",
    session: {
      email: user.profile.email,
      getToken: async () => (await currentUser())?.access_token,
      addPasskey() {
        const query = new URLSearchParams({
          client_id: config.clientId,
          redirect_uri: origin + PASSKEY_ADDED_PATH,
        });
        window.location.assign(`${config.signInUrl}/passkeys/add?${query}`);
      },
      async signOut() {
        // Carry on if this fails, so signing out always works.
        await manager.revokeTokens(["refresh_token"]).catch(() => {});
        await manager.removeUser();
        // Also end the session on the sign-in page itself.
        const query = new URLSearchParams({
          client_id: config.clientId,
          logout_uri: origin,
        });
        window.location.assign(`${config.signInUrl}/logout?${query}`);
      },
    },
  };
}
