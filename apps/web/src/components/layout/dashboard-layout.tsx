"use client";

import { Sidebar } from "./sidebar";

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="nest-bg flex min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-auto border-l border-[#2a2a2a] bg-[#0a0a0a] p-8">
        {children}
      </main>
    </div>
  );
}
