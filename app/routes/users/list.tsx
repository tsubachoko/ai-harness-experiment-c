import { Link } from "react-router";
import { Timestamp } from "../../components/timestamp.tsx";
import { database } from "../../server/app-database.server.ts";
import { loadOrThrow } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { listUsers } from "../../server/services/users.server.ts";
import type { Route } from "./+types/list";

export function loader({ context }: Route.LoaderArgs) {
  const { user } = context.get(sessionContext);
  return loadOrThrow(() => listUsers(database(), user.id));
}

export default function UserList({ loaderData: users }: Route.ComponentProps) {
  return (
    <>
      <title>ユーザー管理 | JSON CMS</title>
      <div className="heading">
        <h1>ユーザー管理</h1>
        <Link to="/users/new" className="button primary" data-testid="user-new">
          新規作成
        </Link>
      </div>
      <div className="scroll">
        <table className="linked-rows" data-testid="user-list">
          <thead>
            <tr>
              <th scope="col">ユーザー名</th>
              <th scope="col">ロール</th>
              <th scope="col">状態</th>
              <th scope="col">作成日時</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} data-testid="user-row" data-username={user.username}>
                <td>
                  <Link to={`/users/${user.id}`}>{user.username}</Link>
                </td>
                <td>{user.role}</td>
                <td>
                  <span className={`badge ${user.active ? "public" : "private"}`}>
                    {user.active ? "有効" : "無効"}
                  </span>
                </td>
                <td>
                  <Timestamp value={user.createdAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
