import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/solicitudes")({
  beforeLoad: () => {
    throw redirect({ to: "/compensaciones", search: { view: "equipo" }, replace: true });
  },
});
