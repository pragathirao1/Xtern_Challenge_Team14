"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Header } from "./Header";
import { BottomNav } from "./BottomNav";
import { SidebarNav } from "./SidebarNav";
import { useAppStore } from "@/store/useAppStore";

/** The first page each role should land on after switching. */
const ROLE_HOME: Record<string, string> = {
  "Supervisor": "/supervisor",
  "Technician": "/orders",
  "Service Rep": "/orders",
  "Manager": "/orders"
};

// AppShell wraps every page, wiring the header and navigation.
// It reads global UI state (role, view mode, offline) from the store.
export default function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);

  const {
    viewMode,
    role,
    offline,
    setRole,
    setViewMode,
    setOffline,
    loadInitialData
  } = useAppStore((state) => ({
    viewMode: state.viewMode,
    role: state.role,
    offline: state.offline,
    setRole: state.setRole,
    setViewMode: state.setViewMode,
    setOffline: state.setOffline,
    loadInitialData: state.loadInitialData
  }));

  // Hydrate data on first client render (backend first, then local seed fallback).
  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleRoleChange = (newRole: typeof role) => {
    if (newRole === role) return;
    setSwitchingTo(newRole);
    setSwitching(true);
    setRole(newRole);
    // Brief loading screen, then navigate to the role's home page.
    setTimeout(() => {
      router.push(ROLE_HOME[newRole] ?? "/orders");
      // Keep overlay visible a moment after navigation starts so the page
      // doesn't flash before the new route renders.
      setTimeout(() => setSwitching(false), 400);
    }, 800);
  };

  // Supervisors always use the sidebar/dashboard layout regardless of viewMode.
  const isAppView = viewMode === "app" && role !== "Supervisor";

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        role={role}
        viewMode={viewMode}
        offline={offline}
        onRoleChange={handleRoleChange}
        onViewModeChange={setViewMode}
        onOfflineChange={setOffline}
      />

      {isAppView ? (
        // App View: header + full-width content + bottom nav
        <>
          <main className="flex-1">{children}</main>
          <BottomNav />
        </>
      ) : (
        // Dashboard View: header + sidebar + content split
        <div className="flex flex-1">
          <SidebarNav />
          <main className="flex-1 overflow-auto">{children}</main>
        </div>
      )}

      {/* Role-switch loading overlay */}
      {switching && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-white">
          <Image
            src="/serviceflow-logo.png"
            alt="ServiceFlow"
            width={72}
            height={72}
            priority
          />
          <div className="text-xl font-bold tracking-tight text-brand-700">
            ServiceFlow
          </div>
          <div className="text-sm text-slate-500">
            Switching to <span className="font-semibold text-slate-800">{switchingTo}</span> dashboard…
          </div>
          {/* Animated spinner */}
          <svg
            className="h-7 w-7 animate-spin text-brand-500"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12" cy="12" r="10"
              stroke="currentColor" strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v8H4z"
            />
          </svg>
        </div>
      )}
    </div>
  );
}

