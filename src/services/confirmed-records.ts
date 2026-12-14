import type { Overtime } from "../types";
export const recordVersion = (record: Overtime) => record.version || 0;

/** Preserve confirmed writes over older/cache snapshots, until the server acknowledges their version. */
export function reconcileOvertime(
  snapshot: Overtime[],
  confirmed: Map<string, Overtime>,
  serverIds = new Set<string>(),
): Overtime[] {
  const byId = new Map(snapshot.map((record) => [record.id, record]));
  for (const [id, record] of confirmed) {
    const observed = byId.get(id);
    if (observed && serverIds.has(id) && recordVersion(observed) >= recordVersion(record))
      confirmed.delete(id);
    else if (!observed || recordVersion(observed) <= recordVersion(record)) byId.set(id, record);
  }
  return [...byId.values()];
}
