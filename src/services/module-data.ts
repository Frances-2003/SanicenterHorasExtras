import type { User } from "@/types";

export type DataModule =
  "horas" | "compensaciones" | "equipo" | "calendario" | "admin" | "attendanceSchedules";
export type DataCollection = "users" | "overtime" | "compensations" | "calendar";

/** Keep HE and CP together wherever availability is calculated. Calendar is a safe projection. */
export function collectionsForModule(module: DataModule, user: User): DataCollection[] {
  if (!user.active) return [];
  switch (module) {
    case "attendanceSchedules":
      return user.role === "jefe" || user.role === "admin" ? ["users"] : [];
    case "admin":
      return user.role === "admin" ? ["users"] : [];
    case "calendario":
      return ["calendar"];
    case "equipo":
      return user.role === "jefe" || user.role === "admin"
        ? ["users", "overtime", "compensations"]
        : [];
    case "horas":
      return ["users", "overtime", "compensations"];
    case "compensaciones":
      return user.role === "trabajador" || user.role === "jefe"
        ? ["users", "overtime", "compensations", "calendar"]
        : [];
  }
}
