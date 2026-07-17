"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, FolderOpen } from "lucide-react";
import Link from "next/link";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project } from "@/lib/api";

export default function ProjectsPage() {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");

  const { data: orgs } = useQuery({
    queryKey: ["organizations"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/api/v1/organizations"),
  });

  const { data: workspaces } = useQuery({
    queryKey: ["workspaces", orgs?.[0]?.id],
    queryFn: () =>
      api.get<{ id: string; name: string }[]>(`/api/v1/organizations/${orgs![0].id}/workspaces`),
    enabled: !!orgs?.[0]?.id,
  });

  const activeWorkspace = workspaceId || workspaces?.[0]?.id || "";

  const { data: projects } = useQuery({
    queryKey: ["projects", activeWorkspace],
    queryFn: () => api.get<Project[]>(`/api/v1/projects?workspace_id=${activeWorkspace}`),
    enabled: !!activeWorkspace,
  });

  const createOrg = useMutation({
    mutationFn: () => api.post("/api/v1/organizations", { name: "My Organization" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["organizations"] }),
  });

  const createProject = useMutation({
    mutationFn: () =>
      api.post<Project>("/api/v1/projects", {
        workspace_id: activeWorkspace,
        name,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setShowCreate(false);
      setName("");
    },
  });

  if (!orgs?.length) {
    return (
      <DashboardLayout>
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white">Get Started</h1>
          <p className="mt-2 text-[#888888]">Create your organization to begin</p>
          <Button className="mt-4" onClick={() => createOrg.mutate()}>
            Create Organization
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Projects</h1>
          <p className="text-[#888888]">Manage your video projects</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" /> New Project
        </Button>
      </div>

      {showCreate && (
        <Card className="mt-6">
          <CardContent className="flex gap-4 pt-6">
            <Input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button onClick={() => createProject.mutate()} disabled={!name}>Create</Button>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
          </CardContent>
        </Card>
      )}

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {projects?.map((project) => (
          <Link key={project.id} href={`/projects/${project.id}`}>
            <Card className="cursor-pointer transition-colors hover:border-[#e0234e]/50">
              <CardHeader>
                <FolderOpen className="h-8 w-8 text-[#e0234e]" />
                <CardTitle>{project.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-[#888888]">{project.description || "No description"}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </DashboardLayout>
  );
}
