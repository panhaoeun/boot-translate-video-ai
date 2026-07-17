import Link from "next/link";
import { cn } from "@/lib/utils";

interface LogoProps {
  className?: string;
  showText?: boolean;
  href?: string;
}

export function Logo({ className, showText = true, href = "/" }: LogoProps) {
  const content = (
    <div className={cn("flex items-center gap-2.5", className)}>
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-8 w-8 shrink-0"
        aria-hidden
      >
        <path
          d="M16 2L28 9V23L16 30L4 23V9L16 2Z"
          stroke="#e0234e"
          strokeWidth="1.5"
          fill="rgba(224,35,78,0.08)"
        />
        <path
          d="M16 8L22 11.5V18.5L16 22L10 18.5V11.5L16 8Z"
          fill="#e0234e"
        />
      </svg>
      {showText && (
        <span className="text-lg font-semibold tracking-tight text-white">
          VoxStudio<span className="accent-text">.</span>
        </span>
      )}
    </div>
  );

  if (href) {
    return <Link href={href}>{content}</Link>;
  }

  return content;
}
