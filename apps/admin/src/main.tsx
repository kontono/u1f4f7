import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, StartError } from "./App.tsx";
import { type AuthConfig, startAuth } from "./auth.ts";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

async function start() {
  const response = await fetch("/config.json");
  if (!response.ok) throw new Error("Could not load config.json");
  const config = (await response.json()) as { auth?: AuthConfig };
  return <App auth={await startAuth(config.auth)} />;
}

const page = await start().catch((error: unknown) => {
  console.error(error);
  return <StartError />;
});
createRoot(root).render(<StrictMode>{page}</StrictMode>);
