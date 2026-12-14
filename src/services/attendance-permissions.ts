import type { User } from "@/types";
import { canManageArea } from "./auth";
export const canMarkAttendance = (actor: User) =>
  actor.active && ["trabajador", "jefe"].includes(actor.role);
export const canExportAttendance = (actor: User) =>
  actor.active && ["jefe", "admin"].includes(actor.role);
export function canManageAttendance(actor: User, worker: User) {
  return (
    actor.active &&
    (actor.role === "admin" ||
      (actor.role === "jefe" &&
        worker.role === "trabajador" &&
        actor.id !== worker.id &&
        canManageArea(actor, worker.area)))
  );
}
