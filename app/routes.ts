import { index, layout, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  // 認証不要
  route("healthz", "routes/healthz.ts"),
  route("api/public/*", "routes/public-entry.ts"),
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.ts"),
  // ログイン必須（app-layout の middleware が検査する）
  layout("routes/app-layout.tsx", [
    index("routes/home.ts"),
    route("entries", "routes/entries/list.tsx"),
    route("entries/new", "routes/entries/new.tsx"),
    route("entries/:id", "routes/entries/edit.tsx"),
    route("entries/:id/history", "routes/entries/history.tsx"),
    route("history", "routes/history/list.tsx"),
    route("history/:id", "routes/history/detail.tsx"),
    route("users", "routes/users/list.tsx"),
    route("users/new", "routes/users/new.tsx"),
    route("users/:id", "routes/users/edit.tsx"),
  ]),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
