export const ACCESS_ROLES = {
  system_administrator: "مسؤول النظام",
  general_manager: "المدير العام",
  reservations_manager: "مدير الحجوزات",
  operations: "الحجوزات والعمليات",
  sales: "المبيعات وخدمة العملاء",
  finance: "المحاسبة والمالية",
  purchasing: "المشتريات وعلاقات الموردين",
  hr_manager: "مسؤول الموارد البشرية",
  viewer: "عرض فقط",
} as const;
export type AccessRole = keyof typeof ACCESS_ROLES;
export function isAccessRole(value: string): value is AccessRole {
  return Object.prototype.hasOwnProperty.call(ACCESS_ROLES, value);
}
export function hasPermission(active: boolean, permissions: readonly string[], permission: string) {
  return active && permissions.includes(permission);
}
export function canManageAccount(
  actor: string,
  target: string,
  active: boolean,
  permissions: readonly string[],
  permission: string,
) {
  return actor !== target && hasPermission(active, permissions, permission);
}
