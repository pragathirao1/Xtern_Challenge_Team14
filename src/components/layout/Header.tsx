"use client";

import Image from "next/image";
import { useState } from "react";

type HeaderProps = {
  role: "Service Rep" | "Technician" | "Supervisor" | "Manager";
  viewMode: "app" | "dashboard";
  offline: boolean;
  onRoleChange: (role: HeaderProps["role"]) => void;
  onViewModeChange: (mode: HeaderProps["viewMode"]) => void;
  onOfflineChange: (offline: boolean) => void;
};

// Header shows the app title and simple toggles for role/view/offline.
export function Header({
  role,
  viewMode,
  offline,
  onRoleChange,
  onViewModeChange,
  onOfflineChange
}: HeaderProps) {
  const [roleOpen, setRoleOpen] = useState(false);

  const roles: HeaderProps["role"][] = [
    "Service Rep",
    "Technician",
    "Supervisor",
    "Manager"
  ];

  return (
    <header className="border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2.5">
          <Image
            src="/serviceflow-logo.png"
            alt="ServiceFlow logo"
            width={36}
            height={36}
            className="rounded-md"
            priority
          />
          <span className="sf-display text-lg font-bold tracking-tight text-brand-700">
            ServiceFlow
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          {/* View mode toggle */}
          <div className="flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-1 py-0.5">
            <button
              type="button"
              onClick={() => onViewModeChange("app")}
              className={`min-h-10 rounded-full px-3 py-2 ${
                viewMode === "app"
                  ? "bg-brand-600 text-white"
                  : "text-slate-600 hover:bg-slate-200"
              }`}
            >
              App
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("dashboard")}
              className={`min-h-10 rounded-full px-3 py-2 ${
                viewMode === "dashboard"
                  ? "bg-brand-600 text-white"
                  : "text-slate-600 hover:bg-slate-200"
              }`}
            >
              Dashboard
            </button>
          </div>

          {/* Role selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setRoleOpen((v) => !v)}
              className="flex min-h-10 items-center gap-2 rounded-full border border-slate-300 bg-white px-3 py-2 text-slate-800 shadow-sm hover:bg-slate-50"
            >
              <span className="hidden sm:inline">Role:</span>
              <span className="font-medium">{role}</span>
            </button>
            {roleOpen && (
              <div className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-slate-200 bg-white text-xs shadow-lg">
                {roles.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onRoleChange(r);
                      setRoleOpen(false);
                    }}
                    className={`block w-full px-3 py-1.5 text-left hover:bg-slate-100 ${
                      r === role ? "text-brand-600 font-medium" : "text-slate-700"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Offline toggle */}
          <button
            type="button"
            onClick={() => onOfflineChange(!offline)}
            className={`flex items-center gap-1 rounded-full border px-3 py-1 ${
              offline
                ? "border-amber-400 bg-amber-50 text-amber-800"
                : "border-emerald-400 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                offline ? "bg-amber-500" : "bg-emerald-500"
              }`}
            />
            <span>{offline ? "Offline (queue)" : "Online (sync)"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

