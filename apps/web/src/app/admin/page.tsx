"use client";

import { useQuery } from "@tanstack/react-query";
import { Shield } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function AdminPage() {
  const { data: stats } = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () =>
      api.get<{ users: number; organizations: number; projects: number; videos: number; jobs: number }>(
        "/api/v1/admin/stats"
      ),
    retry: false,
  });

  const { data: logs } = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () =>
      api.get<{ id: string; action: string; resource: string; created_at: string }[]>(
        "/api/v1/admin/audit-logs"
      ),
    retry: false,
  });

  return (
    <DashboardLayout>
      <div className="flex items-center gap-2">
        <Shield className="h-8 w-8 text-[#e0234e]" />
        <h1 className="text-3xl font-bold text-white">Admin</h1>
      </div>

      {stats ? (
        <div className="mt-8 grid gap-4 md:grid-cols-5">
          {Object.entries(stats).map(([key, value]) => (
            <Card key={key}>
              <CardHeader><CardTitle className="text-sm capitalize text-[#888888]">{key}</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold text-white">{value}</p></CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-[#888888]">Admin access required</p>
      )}

      {logs && (
        <Card className="mt-8">
          <CardHeader><CardTitle>Audit Logs</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {logs.map((log) => (
                <div key={log.id} className="flex justify-between rounded bg-[#141414] p-2 text-sm">
                  <span className="text-[#ededed]">{log.action} — {log.resource}</span>
                  <span className="text-white/40">{log.created_at}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </DashboardLayout>
  );
}
