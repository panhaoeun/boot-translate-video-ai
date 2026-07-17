"use client";

import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Video, Languages, Sparkles } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function DashboardPage() {
  const { data: stats } = useQuery({
    queryKey: ["dashboard-stats"],
    queryFn: () => api.get<{ organizations: number; workspaces: number; projects: number }>(
      "/api/v1/analytics/dashboard"
    ),
  });

  const cards = [
    { label: "Organizations", value: stats?.organizations ?? 0, icon: Sparkles },
    { label: "Workspaces", value: stats?.workspaces ?? 0, icon: FolderOpen },
    { label: "Projects", value: stats?.projects ?? 0, icon: Video },
    { label: "Translations", value: 0, icon: Languages },
  ];

  return (
    <DashboardLayout>
      <div>
        <h1 className="text-3xl font-bold text-white">Dashboard</h1>
        <p className="mt-2 text-[#888888]">Welcome to VoxStudio AI</p>

        <div className="mt-8 grid gap-6 md:grid-cols-4">
          {cards.map(({ label, value, icon: Icon }) => (
            <Card key={label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-[#888888]">{label}</CardTitle>
                <Icon className="h-4 w-4 text-[#e0234e]" />
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-bold text-white">{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
