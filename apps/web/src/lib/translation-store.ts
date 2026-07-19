import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface JobProgress {
  id: string;
  type: string;
  status: string;
  progress: number;
  error?: string | null;
  startedAt?: string;
  completedAt?: string;
}

export interface TranslationState {
  translationId: string | null;
  projectId: string | null;
  videoId: string | null;
  overallStatus: string;
  overallProgress: number;
  currentStep: string;
  jobs: JobProgress[];
  startedAt: number | null;
  error: string | null;

  setTranslation: (data: {
    translationId: string;
    projectId: string;
    videoId: string;
  }) => void;
  updateJob: (job: JobProgress) => void;
  updateJobProgress: (jobId: string, progress: number) => void;
  updateJobStatus: (jobId: string, status: string, error?: string | null) => void;
  setOverallStatus: (status: string) => void;
  setOverallProgress: (progress: number) => void;
  setCurrentStep: (step: string) => void;
  setError: (error: string | null) => void;
  reset: () => void;
}

export const PIPELINE_STAGES: { step: string; weight: number }[] = [
  { step: "UPLOAD", weight: 0 },
  { step: "DOWNLOAD", weight: 5 },
  { step: "METADATA", weight: 10 },
  { step: "THUMBNAIL", weight: 13 },
  { step: "PROXY", weight: 16 },
  { step: "SPEECH_EXTRACT", weight: 20 },
  { step: "SPEECH", weight: 25 },
  { step: "SPEAKER_ANALYSIS", weight: 35 },
  { step: "FACE_ANALYSIS", weight: 40 },
  { step: "TRANSLATION", weight: 50 },
  { step: "VOICE_SEGMENT", weight: 65 },
  { step: "SUBTITLE", weight: 80 },
  { step: "AUDIO_MIX", weight: 85 },
  { step: "LIP_SYNC", weight: 90 },
  { step: "RENDER", weight: 95 },
  { step: "EXPORT", weight: 98 },
  { step: "COMPLETED", weight: 100 },
];

export const useTranslationStore = create<TranslationState>()(
  persist(
    (set, get) => ({
      translationId: null,
      projectId: null,
      videoId: null,
      overallStatus: "IDLE",
      overallProgress: 0,
      currentStep: "",
      jobs: [],
      startedAt: null,
      error: null,

      setTranslation: (data) =>
        set({
          translationId: data.translationId,
          projectId: data.projectId,
          videoId: data.videoId,
          overallStatus: "QUEUED",
          overallProgress: 0,
          currentStep: "SPEECH",
          startedAt: Date.now(),
          error: null,
          jobs: [],
        }),

      updateJob: (job) =>
        set((state) => {
          const existing = state.jobs.findIndex((j) => j.id === job.id);
          let jobs: JobProgress[];
          if (existing >= 0) {
            jobs = [...state.jobs];
            jobs[existing] = { ...jobs[existing], ...job };
          } else {
            jobs = [...state.jobs, job];
          }

          const completedWeight = jobs
            .filter((j) => j.status === "COMPLETED")
            .reduce((sum, j) => {
              const stage = PIPELINE_STAGES.find((s) => s.step === j.type);
              return sum + (stage?.weight || 0);
            }, 0);

          const activeJob = jobs.find((j) => j.status === "PROCESSING");
          const activeWeight = activeJob
            ? PIPELINE_STAGES.find((s) => s.step === activeJob.type)?.weight || 0
            : 0;

          const overallProgress = Math.min(
            99,
            Math.round(
              (completedWeight + activeWeight * (activeJob?.progress || 0) / 100) / 1
            )
          );

          const allDone = jobs.every(
            (j) => j.status === "COMPLETED" || j.status === "FAILED"
          );
          const anyFailed = jobs.some((j) => j.status === "FAILED");

          return {
            jobs,
            overallProgress,
            overallStatus: allDone
              ? anyFailed
                ? "FAILED"
                : "COMPLETED"
              : "PROCESSING",
            currentStep: activeJob?.type || state.currentStep,
            error: anyFailed
              ? jobs.find((j) => j.status === "FAILED")?.error || null
              : state.error,
          };
        }),

      updateJobProgress: (jobId, progress) =>
        set((state) => {
          const jobs = state.jobs.map((j) =>
            j.id === jobId ? { ...j, progress } : j
          );
          return { jobs };
        }),

      updateJobStatus: (jobId, status, error) =>
        set((state) => {
          const jobs = state.jobs.map((j) =>
            j.id === jobId ? { ...j, status, error: error || j.error } : j
          );
          return { jobs, error: error || state.error };
        }),

      setOverallStatus: (status) => set({ overallStatus: status }),
      setOverallProgress: (progress) => set({ overallProgress: progress }),
      setCurrentStep: (step) => set({ currentStep: step }),
      setError: (error) => set({ error }),

      reset: () =>
        set({
          translationId: null,
          projectId: null,
          videoId: null,
          overallStatus: "IDLE",
          overallProgress: 0,
          currentStep: "",
          jobs: [],
          startedAt: null,
          error: null,
        }),
    }),
    {
      name: "vox-translation-store",
      partialize: (state) => ({
        translationId: state.translationId,
        projectId: state.projectId,
        videoId: state.videoId,
        overallStatus: state.overallStatus,
        overallProgress: state.overallProgress,
        currentStep: state.currentStep,
        jobs: state.jobs,
        startedAt: state.startedAt,
        error: state.error,
      }),
    }
  )
);
