import type { User } from "../../domain/user.ts";
import type { Database } from "../database.server.ts";

const COLUMNS = "id, username, role, active, version, created_at AS createdAt";

function toUser(row: Record<string, unknown> | undefined): User | undefined {
  return row && ({ ...row, active: row.active === 1 } as User);
}

export function findUser(db: Database, id: number): User | undefined {
  return toUser(db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id));
}

export function findUserIdByName(db: Database, username: string): number | undefined {
  const row = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
  return row?.id as number | undefined;
}

/** パスワードのハッシュは User に含めず、照合のときだけこの関数で読む。 */
export function findPasswordHash(db: Database, id: number): string | undefined {
  const row = db.prepare("SELECT password_hash AS hash FROM users WHERE id = ?").get(id);
  return row?.hash as string | undefined;
}

export function listUserRows(db: Database): User[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY username`).all();
  return rows.map((row) => toUser(row) as User);
}

export function countOtherActiveAdmins(db: Database, id: number): number {
  const row = db
    .prepare("SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?")
    .get(id);
  return Number(row?.n);
}

export function insertUser(db: Database, user: Omit<User, "id">, passwordHash: string): number {
  const result = db
    .prepare(
      `INSERT INTO users (username, password_hash, role, active, version, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(user.username, passwordHash, user.role, user.active ? 1 : 0, user.version, user.createdAt);
  return Number(result.lastInsertRowid);
}

export function updateUserRow(db: Database, user: User): void {
  db.prepare("UPDATE users SET role = ?, active = ?, version = ? WHERE id = ?").run(
    user.role,
    user.active ? 1 : 0,
    user.version,
    user.id,
  );
}

export function updatePasswordHash(db: Database, id: number, passwordHash: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, id);
}
