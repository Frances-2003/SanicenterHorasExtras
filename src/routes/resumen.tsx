import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/resumen")({
  beforeLoad: () => {
    throw redirect({ to: "/horas", search: { view: "saldos" }, replace: true });
  },
});
