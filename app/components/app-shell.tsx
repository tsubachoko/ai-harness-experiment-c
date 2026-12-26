import type { ReactNode } from "react";
import { Form, NavLink, useNavigation } from "react-router";
import type { Flash } from "../domain/flash.ts";
import { can, type Role } from "../domain/roles.ts";
import { JumpLink } from "./jump-link.tsx";
import { FlashMessage } from "./messages.tsx";

export interface Viewer {
  username: string;
  role: Role;
}

function Navigation({ role }: { role: Role }) {
  return (
    <nav aria-label="メイン">
      <NavLink to="/entries" data-testid="nav-entries">
        エントリ
      </NavLink>
      <NavLink to="/history" data-testid="nav-history">
        変更履歴
      </NavLink>
      {can(role, "user:manage") && (
        <NavLink to="/users" data-testid="nav-users">
          ユーザー管理
        </NavLink>
      )}
    </nav>
  );
}

export function AppShell({
  user,
  flash,
  children,
}: {
  user: Viewer;
  flash: Flash | null;
  children: ReactNode;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <JumpLink to="main" className="skip-link">
        本文へ移動
      </JumpLink>
      <header className="site-header">
        <span className="brand">JSON CMS</span>
        <Navigation role={user.role} />
        <span className="current-user">
          {user.username}（{user.role}）
        </span>
        <Form method="post" action="/logout">
          <button type="submit" data-testid="logout">
            ログアウト
          </button>
        </Form>
      </header>
      <div className="busy" role="status" hidden={!busy}>
        読み込み中…
      </div>
      <main id="main" tabIndex={-1} aria-busy={busy}>
        <FlashMessage flash={flash} />
        {children}
      </main>
    </>
  );
}
