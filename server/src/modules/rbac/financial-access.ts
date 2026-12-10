import { hasPermission, PERMISSIONS } from './permissions'
export function canReadFinancial(role: unknown): boolean {
  return hasPermission(role, PERMISSIONS.FINANCIAL_READ)
}
export function canWriteFinancial(role: unknown): boolean {
  return hasPermission(role, PERMISSIONS.FINANCIAL_WRITE)
}
export function redactFinancial<T extends object, K extends keyof T>(record: T, key: K, allowed: boolean): T | Omit<T, K> {
  if (allowed) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}
