import { SITE_NAME } from "@u1f4f7/core";
import { type ReactNode, useEffect, useState } from "react";
import { callApi, SignedOutError } from "./api.ts";
import type { AuthState, Session } from "./auth.ts";

function Page({ children }: { children: ReactNode }) {
  return (
    <main>
      <h1>{SITE_NAME} Admin</h1>
      {children}
    </main>
  );
}

export function App({ auth }: { auth: AuthState }) {
  return (
    <Page>
      {auth.status === "signedIn" ? (
        <Home session={auth.session} />
      ) : (
        <button type="button" onClick={() => void auth.signIn()}>
          Sign in
        </button>
      )}
    </Page>
  );
}

const MESSAGES = {
  loading: "Checking your access…",
  ready: "You're signed in. Photos and collections will appear here.",
  signedOut: "Your session has ended. Sign out, then sign in again.",
  error: "The server can't be reached. Try reloading the page.",
};

function Home({ session }: { session: Session }) {
  const [status, setStatus] = useState<keyof typeof MESSAGES>("loading");

  useEffect(() => {
    let current = true;
    callApi(session, "/me").then(
      () => current && setStatus("ready"),
      (error: unknown) =>
        current &&
        setStatus(error instanceof SignedOutError ? "signedOut" : "error"),
    );
    return () => {
      current = false;
    };
  }, [session]);

  return (
    <>
      <p role="status">{MESSAGES[status]}</p>
      {session.email && (
        <p>
          {session.email}{" "}
          <button type="button" onClick={() => session.addPasskey()}>
            Add a passkey
          </button>{" "}
          <button type="button" onClick={() => void session.signOut()}>
            Sign out
          </button>
        </p>
      )}
    </>
  );
}

export function StartError() {
  return (
    <Page>
      <p role="alert">
        Sign-in didn&apos;t work. <a href="/">Try again</a>
      </p>
    </Page>
  );
}
