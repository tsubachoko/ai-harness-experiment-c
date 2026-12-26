export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/** entry:manage は、担当者によらない全エントリの変更と、担当者の割り当て。 */
export type Permission = "entry:write" | "entry:manage" | "user:manage";

const GRANTS: Record<Permission, readonly Role[]> = {
  "entry:write": ["admin", "editor"],
  "entry:manage": ["admin"],
  "user:manage": ["admin"],
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[permission].includes(role);
}

/** 担当者が owner であるエントリを変更できるか（F-OWN-2, F-OWN-3）。画面とサーバーの両方が使う。 */
export function canChangeEntry(user: { username: string; role: Role }, owner: string): boolean {
  if (!can(user.role, "entry:write")) return false;
  return can(user.role, "entry:manage") || user.username === owner;
}

/** エントリの担当者に指定できるか（F-OWN-3）。 */
export function canOwnEntries(user: { role: Role; active: boolean }): boolean {
  return user.active && can(user.role, "entry:write");
}
