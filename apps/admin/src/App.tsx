import { SITE_NAME } from "@u1f4f7/core";
import { useSession } from "./session.tsx";
import { useApi } from "./use-api.ts";

export function App() {
  return (
    <main>
      <h1>{SITE_NAME} Admin</h1>
      <Content />
    </main>
  );
}

function Content() {
  const { status, signIn } = useSession();

  switch (status) {
    case "loading":
      return <p role="status">Checking your access…</p>;
    case "signedOut":
      return (
        <button type="button" onClick={() => void signIn()}>
          Sign in
        </button>
      );
    case "error":
      return (
        <p role="alert">
          Sign-in didn&apos;t work. <a href="/">Try again</a>
        </p>
      );
    case "signedIn":
      return <Home />;
  }
}

const MESSAGES = {
  loading: "Checking your access…",
  ready: "You're signed in. Photos and collections will appear here.",
  error: "The server can't be reached. Try reloading the page.",
};

function Home() {
  const { email, addPasskey, signOut } = useSession();
  const me = useApi<{ id: string }>("/me");

  return (
    <>
      <p role="status">{MESSAGES[me.status]}</p>
      {email && (
        <p>
          {email}{" "}
          <button type="button" onClick={addPasskey}>
            Add a passkey
          </button>{" "}
          <button type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </p>
      )}
    </>
  );
}
