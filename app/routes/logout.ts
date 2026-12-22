import { redirect } from "react-router";
import { endSession } from "../server/http/session.server.ts";
import type { Route } from "./+types/logout";

export function loader() {
  return redirect("/entries");
}

export function action({ request }: Route.ActionArgs) {
  return endSession(request);
}
