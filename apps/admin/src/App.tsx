import { SITE_NAME } from "@u1f4f7/core";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";
import { ApiProvider } from "./api.tsx";
import { CollectionPage } from "./CollectionPage.tsx";
import { CollectionsPage } from "./CollectionsPage.tsx";
import { useSession } from "./session.tsx";
import { UploadsProvider } from "./uploads.tsx";

export function App() {
  const { status, signIn } = useSession();
  if (status === "signedIn") return <SignedIn />;

  return (
    <main className="welcome">
      <h1>{SITE_NAME} Admin</h1>
      {status === "loading" && <p role="status">Checking your access…</p>}
      {status === "signedOut" && (
        <button type="button" onClick={() => void signIn()}>
          Sign in
        </button>
      )}
      {status === "error" && (
        <p role="alert">
          Sign-in didn&apos;t work. <a href="/">Try again</a>
        </p>
      )}
    </main>
  );
}

function SignedIn() {
  return (
    <ApiProvider>
      <UploadsProvider>
        <BrowserRouter>
          <Header />
          <main>
            <Routes>
              <Route index element={<CollectionsPage />} />
              <Route path="collections/:id" element={<CollectionPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </BrowserRouter>
      </UploadsProvider>
    </ApiProvider>
  );
}

function Header() {
  const { email, addPasskey, passkeyRefused, signOut } = useSession();
  return (
    <header>
      <Link to="/" className="brand">
        {SITE_NAME} Admin
      </Link>
      {email && (
        <div className="account">
          <span>{email}</span>
          <button type="button" className="quiet" onClick={addPasskey}>
            Add a passkey
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </div>
      )}
      {passkeyRefused && (
        <p role="alert">
          No passkey was added, because you signed in too long ago. Sign out,
          sign in again, then add it.
        </p>
      )}
    </header>
  );
}
