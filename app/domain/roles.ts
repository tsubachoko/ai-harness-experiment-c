export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export type Permission = "entry:write" | "user:manage";

const GRANTS: Record<Permission, readonly Role[]> = {
  "entry:write": ["admin", "editor"],
  "user:manage": ["admin"],
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[permission].includes(role);
}
