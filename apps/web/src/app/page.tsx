import Link from "next/link";
import {
  ArrowRight,
  Video,
  Languages,
  Mic,
  Subtitles,
  Layers,
  Zap,
  Shield,
  GitBranch,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { Button } from "@/components/ui/button";

const features = [
  {
    icon: Layers,
    title: "Modular Projects",
    desc: "Organize workspaces, projects, and assets in a clean, self-contained structure.",
  },
  {
    icon: Zap,
    title: "Async Pipeline",
    desc: "BullMQ workers handle upload, metadata, translation, and render jobs at scale.",
  },
  {
    icon: Shield,
    title: "Enterprise Ready",
    desc: "JWT auth, org workspaces, billing hooks, and admin analytics built in.",
  },
  {
    icon: GitBranch,
    title: "Workflow Engine",
    desc: "Chain speech, translation, voice, subtitle, and render steps automatically.",
  },
];

const productCards = [
  { icon: Video, title: "AI Video Editor", desc: "Professional timeline with unlimited tracks" },
  { icon: Languages, title: "Translation", desc: "Speech recognition, translation, voice transfer" },
  { icon: Mic, title: "Voice Cloning", desc: "Clone, design, and transfer voices with VoxCPM" },
  { icon: Subtitles, title: "Subtitles", desc: "AI captions with SRT, VTT, ASS export" },
];

const stats = [
  { value: "12", label: "Worker queues" },
  { value: "20+", label: "Data models" },
  { value: "18", label: "App routes" },
];

export default function LandingPage() {
  return (
    <div className="nest-bg min-h-screen">
      <SiteHeader />

      {/* Hero — NestJS-style stacked headline */}
      <section className="relative overflow-hidden px-6 pb-24 pt-16 lg:px-8 lg:pt-24">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#e0234e]/5 via-transparent to-transparent" />
        <div className="relative mx-auto max-w-7xl text-center">
          <p className="section-label mb-8">A progressive AI video platform</p>
          <h1 className="hero-headline mx-auto max-w-5xl">
            More than
            <br />
            just a <span className="gradient-text">video editor</span>
          </h1>
          <p className="mx-auto mt-8 max-w-2xl text-lg leading-relaxed text-[#888888]">
            VoxStudio blends best practices for AI media pipelines with a clean, modular
            architecture — keeping translation, dubbing, and editing organized and easy to maintain.
          </p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link href="/register">
              <Button size="lg">
                Get started <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/pricing">
              <Button variant="secondary" size="lg">
                View pricing
              </Button>
            </Link>
          </div>

          <div className="mt-16 flex flex-wrap justify-center gap-12 border-t border-[#2a2a2a] pt-12">
            {stats.map(({ value, label }) => (
              <div key={label}>
                <p className="text-3xl font-bold text-white">{value}</p>
                <p className="mt-1 text-sm text-[#888888]">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Feature intro — mirrors nestjs.com architecture section */}
      <section className="border-t border-[#2a2a2a] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-3xl font-bold text-white md:text-4xl">
              VoxStudio is a modern platform designed to build efficient, scalable video workflows
            </h2>
            <p className="mt-6 text-[#888888]">
              Built on Next.js, FastAPI, and TypeScript workers, VoxStudio combines AI translation,
              voice transfer, and timeline editing in one enterprise-ready stack.
            </p>
          </div>

          <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="nest-card p-6">
                <Icon className="h-6 w-6 text-[#e0234e]" />
                <h3 className="mt-4 font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#888888]">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Product cards */}
      <section className="border-t border-[#2a2a2a] bg-[#0d0d0d] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="section-label text-center">Capabilities</p>
          <h2 className="mt-4 text-center text-3xl font-bold text-white">
            Build your pipeline with an elegant, intuitive workflow
          </h2>
          <div className="mt-16 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {productCards.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="nest-card p-6">
                <Icon className="h-8 w-8 text-[#e0234e]" />
                <h3 className="mt-4 font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm text-[#888888]">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Code snippet — NestJS-style syntax showcase */}
      <section className="border-t border-[#2a2a2a] px-6 py-24 lg:px-8">
        <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
          <div>
            <p className="section-label">Pipeline</p>
            <h2 className="mt-4 text-3xl font-bold text-white">
              Build your app with the most elegant and intuitive syntax
            </h2>
            <p className="mt-4 text-[#888888]">
              Import a video, queue translation jobs, and render dubbed output — all through a
              consistent API and worker architecture.
            </p>
            <Link href="/register" className="mt-8 inline-block">
              <Button>
                Start building <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
          <div className="overflow-hidden rounded-lg border border-[#2a2a2a] bg-[#0d0d0d]">
            <div className="flex items-center gap-2 border-b border-[#2a2a2a] px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-[#e0234e]/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#888888]/40" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#888888]/40" />
              <span className="ml-2 text-xs text-[#666666]">import.ts</span>
            </div>
            <pre className="overflow-x-auto p-6 font-mono text-sm leading-relaxed">
              <code>
                <span className="text-[#888888]">{"// Import from URL\n"}</span>
                <span className="text-[#e0234e]">await</span>
                <span className="text-white"> api.post(</span>
                <span className="text-[#ff3366]">{`"/projects/${`{id}`}/import"`}</span>
                <span className="text-white">, {"{\n"}</span>
                <span className="text-white">{"  url: "}</span>
                <span className="text-[#ff3366]">&quot;https://…/video.mp4&quot;</span>
                <span className="text-white">{",\n  title: "}</span>
                <span className="text-[#ff3366]">&quot;My Video&quot;</span>
                <span className="text-white">{"\n});"}</span>
              </code>
            </pre>
          </div>
        </div>
      </section>

      {/* Enterprise CTA */}
      <section className="border-t border-[#2a2a2a] bg-[#0d0d0d] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <Logo className="justify-center" href={undefined} />
          <h2 className="mt-8 text-3xl font-bold text-white">
            Scale your studio with enterprise-grade AI video tools
          </h2>
          <p className="mt-4 text-[#888888]">
            Translation, dubbing, subtitles, and timeline editing — unified in one platform built
            for teams that can&apos;t afford mistakes.
          </p>
          <div className="mt-10 flex justify-center gap-4">
            <Link href="/register">
              <Button size="lg">Get started free</Button>
            </Link>
            <Link href="/pricing">
              <Button variant="outline" size="lg">
                Enterprise pricing
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
