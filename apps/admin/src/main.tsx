import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { type AuthConfig, SessionProvider } from "./session.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

async function loadConfig() {
  const response = await fetch("/config.json");
  if (!response.ok) throw new Error("Could not load config.json");
  return (await response.json()) as { auth?: AuthConfig };
}

const page = await loadConfig().then(
  ({ auth }) => (
    <SessionProvider config={auth}>
      <App />
    </SessionProvider>
  ),
  (error: unknown) => {
    console.error(error);
    return (
      <p role="alert">The admin app couldn&apos;t start. Try reloading.</p>
    );
  },
);
createRoot(root).render(<StrictMode>{page}</StrictMode>);
