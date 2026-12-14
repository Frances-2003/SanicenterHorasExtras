import type { ReactNode } from "react";
import { SidebarProvider } from "@/components/ui/sidebar";

/** Loaded only for application routes, preserving the sidebar context between modules. */
export default function NavigationFrame({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <div className="w-full">{children}</div>
    </SidebarProvider>
  );
}
