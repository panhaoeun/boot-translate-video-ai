"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Upload, Languages, Film } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project, type Video } from "@/lib/api";

export default function ProjectDetailPage() {
  const params = useParams();
  const projectId = params.id as string;

  const { data: project } = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.get<Project>(`/api/v1/projects/${projectId}`),
  });

  const { data: videos } = useQuery({
    queryKey: ["videos", projectId],
    queryFn: () => api.get<Video[]>(`/api/v1/projects/${projectId}/videos`),
  });

  return (
    <DashboardLayout>
      <Link href="/projects" className="flex items-center gap-2 text-sm text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back to Projects
      </Link>

      <h1 className="mt-4 text-3xl font-bold text-white">{project?.name || "Project"}</h1>
      <p className="text-white/60">{project?.description}</p>

      <div className="mt-6 flex gap-4">
        <Link href={`/upload?project=${projectId}`}>
          <Button variant="secondary"><Upload className="h-4 w-4" /> Upload</Button>
        </Link>
        <Link href={`/translation?project=${projectId}`}>
          <Button variant="secondary"><Languages className="h-4 w-4" /> Translate</Button>
        </Link>
        <Link href={`/editor?project=${projectId}`}>
          <Button variant="secondary"><Film className="h-4 w-4" /> Editor</Button>
        </Link>
      </div>

      <h2 className="mt-8 text-xl font-semibold text-white">Videos</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {videos?.map((video) => (
          <Card key={video.id}>
            <CardHeader>
              <CardTitle>{video.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-white/50">Status: {video.status}</p>
              {video.jobs && (
                <div className="mt-2 space-y-1">
                  {video.jobs.map((job) => (
                    <div key={job.id} className="flex justify-between text-xs text-white/40">
                      <span>{job.type}</span>
                      <span>{job.status} ({job.progress}%)</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </DashboardLayout>
  );
}
