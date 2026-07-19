import Link from "next/link";
import {
  ArrowRight,
  Upload,
  Eye,
  Download,
  Video,
  Languages,
  Mic,
  Subtitles,
  Sparkles,
  Globe,
  Users,
  CheckCircle2,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { Button } from "@/components/ui/button";

const steps = [
  {
    icon: Upload,
    title: "1. Upload",
    desc: "Drag & drop a video or paste a URL. YouTube, TikTok, and direct links all work.",
  },
  {
    icon: Sparkles,
    title: "2. AI Processes",
    desc: "Transcription, speaker detection, face analysis, translation, voice cloning, and lip-sync — all automatic.",
  },
  {
    icon: Eye,
    title: "3. Review",
    desc: "Check AI results. Edit subtitles, adjust voices, or change emotions if needed.",
  },
  {
    icon: Download,
    title: "4. Export",
    desc: "Download MP4, SRT, or share directly. One click, done.",
  },
];

const capabilities = [
  { icon: Languages, title: "Translation", desc: "100+ languages with context-aware AI" },
  { icon: Mic, title: "Voice Cloning", desc: "Natural voices that match the original speaker" },
  { icon: Subtitles, title: "Subtitles", desc: "SRT, ASS, VTT with speaker labels" },
  { icon: Video, title: "Lip Sync", desc: "Synchronized mouth movement" },
];

const stats = [
  { value: "100+", label: "Languages supported" },
  { value: "AI-First", label: "Zero configuration" },
  { value: "One Click", label: "Export & share" },
];

export default function LandingPage() {
  return (
    <div className="nest-bg min-h-screen">
      <SiteHeader />

      <section className="relative overflow-hidden px-6 pb-24 pt-16 lg:px-8 lg:pt-24">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#e0234e]/5 via-transparent to-transparent" />
        <div className="relative mx-auto max-w-7xl text-center">
          <p className="section-label mb-8">AI-Powered Video Translation</p>
          <h1 className="hero-headline mx-auto max-w-5xl">
            Upload &rarr; Review &rarr;
            <br />
            <span className="gradient-text">Export</span>
          </h1>
          <p className="mx-auto mt-8 max-w-2xl text-lg leading-relaxed text-[#888888]">
            VoxStudio AI automatically transcribes, translates, clones voices,
            and lip-syncs your videos. No complex workflows — just upload and let AI do the rest.
          </p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link href="/register">
              <Button size="lg">
                Get started free <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/upload">
              <Button variant="secondary" size="lg">
                Upload a video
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

      <section className="border-t border-[#2a2a2a] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-3xl font-bold text-white md:text-4xl">
              How it works
            </h2>
            <p className="mt-6 text-[#888888]">
              Three simple steps. No learning curve.
            </p>
          </div>
          <div className="mt-16 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {steps.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="nest-card p-6">
                <Icon className="h-8 w-8 text-[#e0234e]" />
                <h3 className="mt-4 font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#888888]">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-[#2a2a2a] bg-[#0d0d0d] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <p className="section-label text-center">Capabilities</p>
          <h2 className="mt-4 text-center text-3xl font-bold text-white">
            Everything AI, automatically
          </h2>
          <div className="mt-16 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {capabilities.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="nest-card p-6">
                <Icon className="h-8 w-8 text-[#e0234e]" />
                <h3 className="mt-4 font-semibold text-white">{title}</h3>
                <p className="mt-2 text-sm text-[#888888]">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-[#2a2a2a] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="text-3xl font-bold text-white">
              What happens after you upload
            </h2>
            <p className="mt-4 text-[#888888]">
              AI works through this pipeline automatically:
            </p>
          </div>
          <div className="mt-12 mx-auto max-w-2xl space-y-3">
            {[
              "Audio Extraction",
              "Speech Recognition",
              "Speaker Detection",
              "Language Detection",
              "Face & Emotion Detection",
              "Translation",
              "Voice Cloning",
              "Subtitle Generation",
              "Lip Sync",
              "Render",
            ].map((step) => (
              <div key={step} className="flex items-center gap-3 text-sm">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-[#c0c0c0]">{step}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-[#2a2a2a] bg-[#0d0d0d] px-6 py-24 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <Logo className="justify-center" href={undefined} />
          <h2 className="mt-8 text-3xl font-bold text-white">
            Ready to translate your video?
          </h2>
          <p className="mt-4 text-[#888888]">
            Upload once, export in any language. AI handles the rest.
          </p>
          <div className="mt-10 flex justify-center gap-4">
            <Link href="/register">
              <Button size="lg">Get started free</Button>
            </Link>
            <Link href="/upload">
              <Button variant="outline" size="lg">
                Upload a video
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
