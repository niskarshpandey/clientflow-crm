export const dayMs = 86400000
export function utcDay(value: Date) {
  return new Date(value.toISOString().slice(0, 10))
}
export function addDays(value: Date, days: number) {
  return new Date(value.getTime() + days * dayMs)
}
export function openStatuses(): ('COMPLETED' | 'CANCELLED')[] {
  return ['COMPLETED', 'CANCELLED']
}
export function deadlineGroup(due: Date, status: string, today: Date) {
  if (status === 'COMPLETED') return 'completed'
  if (status === 'CANCELLED') return 'cancelled'
  if (due < today) return 'overdue'
  return due < addDays(today, 1) ? 'today' : 'upcoming'
}
