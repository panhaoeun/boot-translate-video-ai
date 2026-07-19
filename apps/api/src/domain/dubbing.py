"""Dubbing studio domain helpers — speakers, segments, VoxCPM prompts."""

from __future__ import annotations

from typing import Any

VOICE_STYLE_PRESETS: dict[str, dict[str, Any]] = {
    "Child Soft": {
        "ageGroup": "Child",
        "energy": 0.8,
        "pitch": "High",
        "speakingRate": 1.05,
        "traits": ["Soft", "High energy", "Playful", "Curious"],
    },
    "Young Adult": {
        "ageGroup": "Adult",
        "energy": 0.65,
        "pitch": "Medium",
        "speakingRate": 1.0,
        "traits": ["Natural", "Friendly", "Conversational"],
    },
    "Professional Presenter": {
        "ageGroup": "Adult",
        "energy": 0.7,
        "pitch": "Medium",
        "speakingRate": 0.95,
        "traits": ["Clear", "Confident", "Balanced"],
    },
    "Documentary Narrator": {
        "ageGroup": "Adult",
        "energy": 0.4,
        "pitch": "Low",
        "speakingRate": 0.85,
        "traits": ["Calm", "Deep", "Slow"],
    },
    "Elder Speaker": {
        "ageGroup": "Senior",
        "energy": 0.35,
        "pitch": "Low",
        "speakingRate": 0.9,
        "traits": ["Gentle", "Relaxed", "Mature"],
    },
    "Podcast Host": {
        "ageGroup": "Adult",
        "energy": 0.75,
        "pitch": "Medium",
        "speakingRate": 1.0,
        "traits": ["Warm", "Expressive", "Engaging"],
    },
    "Movie Character": {
        "ageGroup": "Adult",
        "energy": 0.85,
        "pitch": "Medium",
        "speakingRate": 1.0,
        "traits": ["Dramatic", "Cinematic", "Emotional"],
    },
}

EMOTION_OPTIONS = [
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
]


def infer_style_from_label(label: str, age_group: str | None = None) -> str:
    lower = (label or "").lower()
    age = (age_group or "").lower()
    if "child" in lower or age == "child":
        return "Child Soft"
    if "elder" in lower or "senior" in age:
        return "Elder Speaker"
    if "narrat" in lower or "document" in lower:
        return "Documentary Narrator"
    if "host" in lower or "podcast" in lower:
        return "Podcast Host"
    if "present" in lower:
        return "Professional Presenter"
    if "character" in lower or "movie" in lower:
        return "Movie Character"
    return "Young Adult"


def build_voice_design_prompt(
    *,
    age_group: str = "Adult",
    style: str = "Young Adult",
    energy: float = 0.65,
    pitch: str = "Medium",
    speaking_rate: float = 1.0,
    emotion: str = "Neutral",
    intensity: int = 50,
    accent: str | None = None,
    custom_prompt: str | None = None,
) -> str:
    if custom_prompt and custom_prompt.strip():
        base = custom_prompt.strip()
    else:
        preset = VOICE_STYLE_PRESETS.get(style, {})
        traits = ", ".join(preset.get("traits") or ["natural"])
        base = (
            f"A {age_group.lower()} human speaker, {style}, {traits}, "
            f"energy {int(energy * 100)}%, pitch {pitch}, speaking rate {speaking_rate}"
        )
        if accent:
            base += f", accent {accent}"
    return f"{base}, emotion {emotion} at {intensity}% intensity"


def speaker_to_dict(speaker: Any) -> dict[str, Any]:
    return {
        "id": speaker.id,
        "project_id": speaker.projectId,
        "video_id": speaker.videoId,
        "label": speaker.label,
        "age_group": speaker.ageGroup,
        "style": speaker.style,
        "energy": speaker.energy,
        "pitch": speaker.pitch,
        "speaking_rate": speaker.speakingRate,
        "language": speaker.language,
        "accent": speaker.accent,
        "confidence": speaker.confidence,
        "voice_id": speaker.voiceId,
        "reference_audio_key": speaker.referenceAudioKey,
        "voice_prompt": speaker.voicePrompt,
        "preserve_identity": speaker.preserveIdentity,
        "metadata": speaker.metadata,
    }


def segment_to_dict(segment: Any) -> dict[str, Any]:
    return {
        "id": segment.id,
        "video_id": segment.videoId,
        "translation_id": segment.translationId,
        "speaker_id": segment.speakerId,
        "start_ms": segment.startMs,
        "end_ms": segment.endMs,
        "original_text": segment.originalText,
        "translated_text": segment.translatedText,
        "emotion": segment.emotion,
        "emotion_intensity": segment.emotionIntensity,
        "playback_speed": segment.playbackSpeed,
        "pitch": segment.pitch,
        "pause_ms": segment.pauseMs,
        "pronunciation": segment.pronunciation,
        "audio_key": segment.audioKey,
        "confidence": segment.confidence,
        "alignment": segment.alignment,
    }


def build_timeline_from_segments(
    *,
    duration_sec: float,
    video_id: str,
    translation_id: str,
    source_lang: str,
    target_lang: str,
    speakers: list[Any],
    segments: list[Any],
) -> dict[str, Any]:
    speaker_map = {s.id: s for s in speakers}
    dialogue_clips = []
    subtitle_clips = []
    for seg in segments:
        sp = speaker_map.get(seg.speakerId)
        start = seg.startMs / 1000.0
        end = seg.endMs / 1000.0
        dialogue_clips.append(
            {
                "id": f"dlg-{seg.id}",
                "start": start,
                "end": end,
                "kind": "dialogue",
                "segmentId": seg.id,
                "speakerId": seg.speakerId,
                "speakerLabel": sp.label if sp else "Speaker",
                "originalText": seg.originalText,
                "translatedText": seg.translatedText,
                "emotion": seg.emotion,
                "emotionIntensity": seg.emotionIntensity,
                "voiceStyle": sp.style if sp else None,
                "playbackSpeed": seg.playbackSpeed,
                "pitch": seg.pitch,
                "pauseMs": seg.pauseMs,
                "audioKey": seg.audioKey,
                "label": (seg.translatedText or seg.originalText or "")[:48],
            }
        )
        subtitle_clips.append(
            {
                "id": f"sub-{seg.id}",
                "start": start,
                "end": end,
                "kind": "subtitle",
                "segmentId": seg.id,
                "label": (seg.translatedText or seg.originalText or "")[:64],
                "translatedText": seg.translatedText,
                "originalText": seg.originalText,
            }
        )

    return {
        "duration": max(duration_sec, 1.0),
        "playhead": 0,
        "translationId": translation_id,
        "videoId": video_id,
        "sourceLang": source_lang,
        "targetLang": target_lang,
        "speakers": [
            {
                "id": s.id,
                "label": s.label,
                "ageGroup": s.ageGroup,
                "voiceStyle": s.style,
                "energy": s.energy,
                "pitch": s.pitch,
                "speakingRate": s.speakingRate,
                "voicePrompt": s.voicePrompt,
                "preserveIdentity": s.preserveIdentity,
            }
            for s in speakers
        ],
        "tracks": [
            {
                "id": "video-1",
                "type": "video",
                "label": "Video",
                "clips": [
                    {
                        "id": "v1",
                        "start": 0,
                        "end": max(duration_sec, 1.0),
                        "kind": "media",
                        "label": "Main Video",
                    }
                ],
            },
            {
                "id": "dialogue-1",
                "type": "dialogue",
                "label": "Dialogue",
                "clips": dialogue_clips,
            },
            {
                "id": "bgm-1",
                "type": "bgm",
                "label": "BGM / Ambient",
                "clips": [
                    {
                        "id": "bgm1",
                        "start": 0,
                        "end": max(duration_sec, 1.0),
                        "kind": "bgm",
                        "label": "Background",
                    }
                ],
            },
            {
                "id": "subtitle-1",
                "type": "subtitle",
                "label": "Subtitles",
                "clips": subtitle_clips,
            },
        ],
        "exportDefaults": {
            "container": "mp4",
            "resolution": "1080p",
            "videoCodec": "h264",
            "audioFormat": "aac",
            "subtitleFormat": "srt",
            "preserveBgm": True,
            "preserveAmbient": True,
            "replaceDialogueOnly": True,
            "normalizeLoudness": True,
            "removeClipping": True,
            "multiLanguageTracks": False,
            "lipSync": False,
        },
    }
