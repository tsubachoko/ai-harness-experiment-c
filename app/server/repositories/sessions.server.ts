import type { Database } from "../database.server.ts";

export function insertSession(
  db: Database,
  session: { tokenHash: string; userId: number; expiresAt: string },
): void {
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    session.tokenHash,
    session.userId,
    session.expiresAt,
  );
}

export function findSessionUserId(
  db: Database,
  tokenHash: string,
  now: string,
): number | undefined {
  const row = db
    .prepare("SELECT user_id AS userId FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .get(tokenHash, now);
  return row?.userId as number | undefined;
}

export function deleteSession(db: Database, tokenHash: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function deleteExpiredSessions(db: Database, now: string): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
}

export function deleteUserSessions(db: Database, userId: number, exceptTokenHash = ""): void {
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(
    userId,
    exceptTokenHash,
  );
}
