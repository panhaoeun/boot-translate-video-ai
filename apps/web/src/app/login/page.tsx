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
  email: z.string().email(),
  password: z.string().min(8),
});

type FormData = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: FormData) => {
    const tokens = await api.post<{ access_token: string; refresh_token: string }>(
      "/api/v1/auth/login",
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
          <CardTitle className="mt-4">Welcome back</CardTitle>
          <CardDescription>Sign in to VoxStudio AI</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <Input placeholder="Email" type="email" {...register("email")} />
              {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email.message}</p>}
            </div>
            <div>
              <Input placeholder="Password" type="password" {...register("password")} />
              {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password.message}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-[#888888]">
            No account?{" "}
            <Link href="/register" className="link-accent">
              Register
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
