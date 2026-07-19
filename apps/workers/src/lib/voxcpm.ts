/**
 * Client for the standalone VoxCPM2 bot (apps/ai-voxcpm).
 */

import { buildVoiceDesignPrompt, type EmotionState, type SpeakerProfile } from "./dubbing.js";

const SERVICE_URL = (process.env.VOXCPM_SERVICE_URL || "http://localhost:8100").replace(/\/$/, "");

export interface SegmentTtsInput {
  translatedText: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  speakerProfile: SpeakerProfile;
  emotion: EmotionState;
  voicePrompt?: string | null;
  preserveIdentity?: boolean;
  referenceAudioB64?: string | null;
  cfgValue?: number;
  inferenceTimesteps?: number;
}

export interface SegmentTtsResult {
  audio: Buffer;
  duration: number;
  sampleRate: number;
  confidence: number;
  designedText?: string;
}

export async function synthesizeSegment(input: SegmentTtsInput): Promise<SegmentTtsResult> {
  const prompt =
    input.voicePrompt?.trim() ||
    buildVoiceDesignPrompt(input.speakerProfile, input.emotion);

  if (input.preserveIdentity && input.referenceAudioB64) {
    const res = await fetch(`${SERVICE_URL}/v1/voice-transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: input.translatedText,
        reference_audio_b64: input.referenceAudioB64,
        lang: input.targetLanguage || "en",
        style: prompt,
        cfg_value: input.cfgValue ?? 2.0,
        inference_timesteps: input.inferenceTimesteps ?? 10,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`VoxCPM voice-transfer failed: ${res.status} ${detail}`);
    }
    const payload = (await res.json()) as {
      audio_hex: string;
      duration?: number;
      sample_rate?: number;
    };
    return {
      audio: Buffer.from(payload.audio_hex, "hex"),
      duration: payload.duration ?? 1,
      sampleRate: payload.sample_rate ?? 48000,
      confidence: 0.75,
    };
  }

  const res = await fetch(`${SERVICE_URL}/v1/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: input.translatedText,
      voice_id: String(input.speakerProfile.style || "young-adult")
        .toLowerCase()
        .replace(/\s+/g, "-"),
      lang: input.targetLanguage || "en",
      emotion: String(input.emotion.type || "Neutral").toLowerCase(),
      voice_prompt: prompt,
      cfg_value: input.cfgValue ?? 2.0,
      inference_timesteps: input.inferenceTimesteps ?? 10,
      seed: 42,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`VoxCPM TTS failed: ${res.status} ${detail}`);
  }

  const payload = (await res.json()) as {
    audio_hex: string;
    duration?: number;
    sample_rate?: number;
    designed_text?: string;
  };

  return {
    audio: Buffer.from(payload.audio_hex, "hex"),
    duration: payload.duration ?? 1,
    sampleRate: payload.sample_rate ?? 48000,
    confidence: 0.85,
    designedText: payload.designed_text,
  };
}

export async function voxcpmHealth(): Promise<Record<string, unknown>> {
  const res = await fetch(`${SERVICE_URL}/health`);
  if (!res.ok) throw new Error(`VoxCPM health ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}
