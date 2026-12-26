import { data, Outlet } from "react-router";
import { AppShell } from "../components/app-shell.tsx";
import { ErrorView } from "../components/error-view.tsx";
import { takeFlash } from "../server/http/flash.server.ts";
import { requireLogin, sessionContext } from "../server/http/session.server.ts";
import type { Route } from "./+types/app-layout";

export const middleware: Route.MiddlewareFunction[] = [requireLogin];

export async function loader({ request, context }: Route.LoaderArgs) {
  const { username, role } = context.get(sessionContext).user;
  const { flash, headers } = await takeFlash(request);
  return data({ user: { username, role }, flash }, { headers });
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  return (
    <AppShell user={loaderData.user} flash={loaderData.flash}>
      <Outlet context={loaderData.user} />
    </AppShell>
  );
}

export function ErrorBoundary({ error, loaderData }: Route.ErrorBoundaryProps) {
  if (!loaderData) return <ErrorView error={error} />;
  return (
    <AppShell user={loaderData.user} flash={null}>
      <ErrorView error={error} />
    </AppShell>
  );
}
