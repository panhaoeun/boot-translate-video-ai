"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";

const schema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8),
});

type FormData = z.infer<typeof schema>;

export default function RegisterPage() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: FormData) => {
    const tokens = await api.post<{ access_token: string; refresh_token: string }>(
      "/api/v1/auth/register",
      data
    );
    localStorage.setItem("access_token", tokens.access_token);
    localStorage.setItem("refresh_token", tokens.refresh_token);
    const user = await api.get<{ id: string; email: string; name: string | null; avatar_url: string | null; role: string }>(
      "/api/v1/auth/me"
    );
    setAuth(user, tokens.access_token, tokens.refresh_token);
    router.push("/dashboard");
  };

  return (
    <div className="nest-bg flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md border-[#2a2a2a] bg-[#141414]">
        <CardHeader className="text-center">
          <Logo className="mx-auto justify-center" href={undefined} />
          <CardTitle className="mt-4">Create account</CardTitle>
          <CardDescription>Start creating with VoxStudio AI</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input placeholder="Name" {...register("name")} />
            <Input placeholder="Email" type="email" {...register("email")} />
            <Input placeholder="Password" type="password" {...register("password")} />
            {errors.email && <p className="text-xs text-red-400">{errors.email.message}</p>}
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Creating..." : "Create account"}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-[#888888]">
            Have an account?{" "}
            <Link href="/login" className="link-accent">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
