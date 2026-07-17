"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function AnalyticsPage() {
  const [projectId, setProjectId] = useState("");

  const { data: stats } = useQuery({
    queryKey: ["project-analytics", projectId],
    queryFn: () =>
      api.get<{
        videos: number;
        translations: number;
        jobs: { total: number; completed: number; failed: number; processing: number };
      }>(`/api/v1/analytics/projects/${projectId}`),
    enabled: !!projectId,
  });

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Analytics</h1>
      <Input
        placeholder="Project ID"
        value={projectId}
        onChange={(e) => setProjectId(e.target.value)}
        className="mt-4 max-w-md"
      />

      {stats && (
        <div className="mt-8 grid gap-6 md:grid-cols-4">
          {[
            { label: "Videos", value: stats.videos },
            { label: "Translations", value: stats.translations },
            { label: "Jobs Completed", value: stats.jobs.completed },
            { label: "Jobs Failed", value: stats.jobs.failed },
          ].map(({ label, value }) => (
            <Card key={label}>
              <CardHeader>
                <BarChart3 className="h-5 w-5 text-[#e0234e]" />
                <CardTitle className="text-sm text-[#888888]">{label}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-bold text-white">{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
