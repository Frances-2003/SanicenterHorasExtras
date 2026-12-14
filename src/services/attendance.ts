import { useEffect, useState } from "react";
import { listenAttendanceDay, listenAssignedSchedule } from "./store";
import type { AttendanceDay, WorkSchedule } from "@/types/attendance";

/** Two small subscriptions, disposed on date/user/tab change; no financial history. */
export function useAttendanceToday(uid: string, date: string | null) {
  const [day, setDay] = useState<AttendanceDay | null>(null);
  const [schedule, setSchedule] = useState<WorkSchedule | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const stops: (() => void)[] = [];
    setDay(null);
    setSchedule(null);
    setLoaded(null);
    setError(null);
    if (!date) return;
    const fail = () => {
      if (live)
        setError(
          "No se pudo consultar la jornada o el horario. Revisa la conexión y la activación de las reglas de Asistencia.",
        );
    };
    const pending = new Set(["day", "schedule"]);
    const ready = (name: string) => {
      pending.delete(name);
      if (!pending.size) setLoaded(`${uid}:${date}`);
    };
    const keep = (stop: () => void) => {
      if (live) stops.push(stop);
      else stop();
    };
    void listenAttendanceDay(
      uid,
      date,
      (value) => {
        if (!live) return;
        setDay((previous) =>
          previous && (!value || previous.version > value.version) ? previous : value,
        );
        ready("day");
      },
      fail,
    )
      .then(keep)
      .catch(fail);
    void listenAssignedSchedule(
      uid,
      date,
      (value) => {
        if (!live) return;
        setSchedule(value);
        ready("schedule");
      },
      fail,
    )
      .then(keep)
      .catch(fail);
    return () => {
      live = false;
      stops.forEach((stop) => stop());
    };
  }, [uid, date]);
  return {
    day: day?.workerId === uid && day.date === date ? day : null,
    schedule,
    loading: loaded !== `${uid}:${date}`,
    error,
    confirm: (value: AttendanceDay) =>
      setDay((previous) => (previous && previous.version > value.version ? previous : value)),
  };
}
