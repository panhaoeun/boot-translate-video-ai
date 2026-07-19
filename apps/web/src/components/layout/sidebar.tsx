"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  FolderOpen,
  Upload,
  Languages,
  Mic,
  Subtitles,
  Film,
  BarChart3,
  CreditCard,
  Settings,
  LogOut,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderOpen },
  { href: "/upload", label: "Upload", icon: Upload },
  { href: "/translation", label: "Translation", icon: Languages },
  { href: "/voices", label: "Voice Library", icon: Mic },
  { href: "/subtitles", label: "Subtitles", icon: Subtitles },
  { href: "/editor", label: "Timeline Editor & Dubbing Studio", icon: Film },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/billing", label: "Billing", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, refreshToken, clearAuth } = useAuthStore();

  const handleSignOut = async () => {
    try {
      const token =
        refreshToken ||
        (typeof window !== "undefined" ? localStorage.getItem("refresh_token") : null);
      if (token) {
        await api.post("/api/v1/auth/logout", { refresh_token: token });
      }
    } catch {
      // Local sign-out still proceeds if the API session is already gone.
    }
    clearAuth();
    router.push("/login");
  };

  return (
    <aside className="flex h-screen w-64 shrink-0 flex-col bg-[#0a0a0a]">
      <div className="border-b border-[#2a2a2a] p-5">
        <Logo href="/dashboard" />
      </div>

      <nav className="flex-1 space-y-0.5 p-3">
        {navItems.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
              pathname.startsWith(href)
                ? "bg-[#e0234e]/10 text-[#e0234e]"
                : "text-[#888888] hover:bg-[#141414] hover:text-white"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </Link>
        ))}
      </nav>

      <div className="border-t border-[#2a2a2a] p-4">
        <p className="truncate text-sm text-white">{user?.name || user?.email}</p>
        <button
          onClick={handleSignOut}
          className="mt-2 flex items-center gap-2 text-sm text-[#888888] transition-colors hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
