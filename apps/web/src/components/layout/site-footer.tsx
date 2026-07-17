import Link from "next/link";
import { Logo } from "@/components/brand/logo";

const footerColumns = [
  {
    title: "Product",
    links: [
      { href: "/dashboard", label: "Dashboard" },
      { href: "/upload", label: "Upload" },
      { href: "/translation", label: "Translation" },
      { href: "/editor", label: "Editor" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/pricing", label: "Pricing" },
      { href: "/voices", label: "Voice Library" },
      { href: "/subtitles", label: "Subtitles" },
      { href: "/analytics", label: "Analytics" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/login", label: "Sign in" },
      { href: "/register", label: "Register" },
      { href: "/settings", label: "Settings" },
      { href: "/billing", label: "Billing" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-[#2a2a2a] bg-[#0a0a0a]">
      <div className="mx-auto max-w-7xl px-6 py-16 lg:px-8">
        <div className="grid gap-12 md:grid-cols-4">
          <div>
            <Logo href="/" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#888888]">
              Enterprise AI video editor, translator, and voice platform — inspired by clean,
              modular architecture.
            </p>
          </div>
          {footerColumns.map((col) => (
            <div key={col.title}>
              <h4 className="text-sm font-semibold text-white">{col.title}</h4>
              <ul className="mt-4 space-y-3">
                {col.links.map(({ href, label }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className="text-sm text-[#888888] transition-colors hover:text-white"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-[#2a2a2a] pt-8 sm:flex-row">
          <p className="text-xs text-[#666666]">
            UI inspired by{" "}
            <a
              href="https://nestjs.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="link-accent"
            >
              NestJS
            </a>
            . Released under MIT License.
          </p>
          <p className="text-xs text-[#666666]">© {new Date().getFullYear()} VoxStudio AI</p>
        </div>
      </div>
    </footer>
  );
}
