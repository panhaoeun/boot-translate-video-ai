/**
 * Shared dubbing-studio types for Timeline Editor + VoxCPM pipeline.
 * Mirrors the intelligent speaker / emotion / export contracts.
 */

export type AgeGroup = "Child" | "Teen" | "Adult" | "Senior";
export type PitchBand = "Low" | "Medium" | "High";

export type VoiceStyleClass =
  | "Child Soft"
  | "Young Adult"
  | "Professional Presenter"
  | "Documentary Narrator"
  | "Elder Speaker"
  | "Podcast Host"
  | "Movie Character";

export type EmotionType =
  | "Neutral"
  | "Happy"
  | "Sad"
  | "Angry"
  | "Fear"
  | "Excited"
  | "Calm"
  | "Inspirational"
  | "Romantic"
  | "Serious"
  | "Emotional"
  | "Friendly"
  | "Professional"
  | "Documentary"
  | "Storytelling"
  | "Energetic";

export interface SpeakerProfile {
  ageGroup: AgeGroup;
  style: VoiceStyleClass | string;
  energy: number;
  pitch: PitchBand | string;
  speakingRate: number;
  emotionalTone?: string;
  accent?: string;
  language?: string;
  confidence?: number;
  vocalCharacteristics?: string[];
  speakingStyle?: string;
}

export interface EmotionState {
  type: EmotionType | string;
  intensity: number; // 0–1
}

export interface VoxCPMSegmentRequest {
  sourceLanguage: string;
  targetLanguage: string;
  originalAudio?: string;
  translatedText: string;
  speakerProfile: SpeakerProfile;
  emotion: EmotionState;
  voiceOptions: {
    preserveIdentity: boolean;
    creativeVoiceDesign: boolean;
    voicePrompt?: string;
    voiceId?: string;
  };
}

export interface VoxCPMSegmentResponse {
  audioKey?: string;
  duration: number;
  confidence: number;
  alignment?: { start: number; end: number; text: string }[];
  designedText?: string;
}

export interface DialogueClipData {
  id: string;
  start: number;
  end: number;
  label?: string;
  assetId?: string;
  kind: "dialogue";
  segmentId?: string;
  speakerId?: string;
  speakerLabel?: string;
  originalText?: string;
  translatedText?: string;
  emotion?: string;
  emotionIntensity?: number;
  voiceStyle?: string;
  playbackSpeed?: number;
  pitch?: number;
  pauseMs?: number;
  audioKey?: string;
}

export interface TimelineClipBase {
  id: string;
  start: number;
  end: number;
  assetId?: string;
  label?: string;
  kind?: "media" | "dialogue" | "bgm" | "subtitle";
  // Dialogue extras (optional for media clips)
  segmentId?: string;
  speakerId?: string;
  speakerLabel?: string;
  originalText?: string;
  translatedText?: string;
  emotion?: string;
  emotionIntensity?: number;
  voiceStyle?: string;
  playbackSpeed?: number;
  pitch?: number;
  pauseMs?: number;
  audioKey?: string;
}

export interface DubbingTimelineData {
  duration: number;
  playhead: number;
  translationId?: string;
  videoId?: string;
  targetLang?: string;
  sourceLang?: string;
  speakers?: Array<{
    id: string;
    label: string;
    ageGroup?: string;
    voiceStyle?: string;
    energy?: number;
    pitch?: string;
    speakingRate?: number;
    voicePrompt?: string;
    preserveIdentity?: boolean;
  }>;
  tracks: Array<{
    id: string;
    type: "video" | "audio" | "dialogue" | "bgm" | "subtitle";
    label?: string;
    clips: TimelineClipBase[];
  }>;
  exportDefaults?: ExportOptions;
}

export interface ExportOptions {
  container: "mp4" | "mov" | "webm";
  resolution: "1080p" | "2k" | "4k";
  videoCodec: "h264" | "h265" | "av1";
  audioFormat?: "wav" | "mp3" | "aac";
  subtitleFormat?: "srt" | "ass" | "vtt";
  preserveBgm: boolean;
  preserveAmbient: boolean;
  replaceDialogueOnly: boolean;
  normalizeLoudness: boolean;
  removeClipping: boolean;
  multiLanguageTracks: boolean;
  lipSync: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  container: "mp4",
  resolution: "1080p",
  videoCodec: "h264",
  audioFormat: "aac",
  subtitleFormat: "srt",
  preserveBgm: true,
  preserveAmbient: true,
  replaceDialogueOnly: true,
  normalizeLoudness: true,
  removeClipping: true,
  multiLanguageTracks: false,
  lipSync: true,
};

export const EMOTION_OPTIONS: EmotionType[] = [
  "Neutral",
  "Happy",
  "Sad",
  "Angry",
  "Fear",
  "Excited",
  "Calm",
  "Inspirational",
  "Romantic",
  "Serious",
  "Emotional",
  "Friendly",
  "Professional",
  "Documentary",
  "Storytelling",
  "Energetic",
];

export const VOICE_STYLE_PRESETS: Record<
  VoiceStyleClass,
  { ageGroup: AgeGroup; energy: number; pitch: PitchBand; speakingRate: number; traits: string[] }
> = {
  "Child Soft": {
    ageGroup: "Child",
    energy: 0.8,
    pitch: "High",
    speakingRate: 1.05,
    traits: ["Soft", "High energy", "Playful", "Curious"],
  },
  "Young Adult": {
    ageGroup: "Adult",
    energy: 0.65,
    pitch: "Medium",
    speakingRate: 1.0,
    traits: ["Natural", "Friendly", "Conversational"],
  },
  "Professional Presenter": {
    ageGroup: "Adult",
    energy: 0.7,
    pitch: "Medium",
    speakingRate: 0.95,
    traits: ["Clear", "Confident", "Balanced"],
  },
  "Documentary Narrator": {
    ageGroup: "Adult",
    energy: 0.4,
    pitch: "Low",
    speakingRate: 0.85,
    traits: ["Calm", "Deep", "Slow"],
  },
  "Elder Speaker": {
    ageGroup: "Senior",
    energy: 0.35,
    pitch: "Low",
    speakingRate: 0.9,
    traits: ["Gentle", "Relaxed", "Mature"],
  },
  "Podcast Host": {
    ageGroup: "Adult",
    energy: 0.75,
    pitch: "Medium",
    speakingRate: 1.0,
    traits: ["Warm", "Expressive", "Engaging"],
  },
  "Movie Character": {
    ageGroup: "Adult",
    energy: 0.85,
    pitch: "Medium",
    speakingRate: 1.0,
    traits: ["Dramatic", "Cinematic", "Emotional"],
  },
};

export function buildVoiceDesignPrompt(profile: SpeakerProfile, emotion: EmotionState): string {
  const traits =
    VOICE_STYLE_PRESETS[profile.style as VoiceStyleClass]?.traits?.join(", ") ||
    profile.speakingStyle ||
    "natural";
  return (
    `A ${profile.ageGroup.toLowerCase()} human speaker, ${profile.style}, ${traits}, ` +
    `energy ${Math.round(profile.energy * 100)}%, pitch ${profile.pitch}, ` +
    `speaking rate ${profile.speakingRate}, emotion ${emotion.type} at ` +
    `${Math.round(emotion.intensity * 100)}% intensity`
  );
}
