"""Subtitle generation utilities."""

from dataclasses import dataclass


@dataclass
class SubtitleSegment:
    index: int
    start: float
    end: float
    text: str


def segments_to_srt(segments: list[SubtitleSegment]) -> str:
    lines = []
    for seg in segments:
        lines.append(str(seg.index))
        lines.append(f"{_format_time(seg.start)} --> {_format_time(seg.end)}")
        lines.append(seg.text)
        lines.append("")
    return "\n".join(lines)


def segments_to_vtt(segments: list[SubtitleSegment]) -> str:
    lines = ["WEBVTT", ""]
    for seg in segments:
        lines.append(f"{_format_time(seg.start, vtt=True)} --> {_format_time(seg.end, vtt=True)}")
        lines.append(seg.text)
        lines.append("")
    return "\n".join(lines)


def segments_to_ass(segments: list[SubtitleSegment], title: str = "VoxStudio") -> str:
    header = f"""[Script Info]
Title: {title}
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for seg in segments:
        events.append(
            f"Dialogue: 0,{_format_ass_time(seg.start)},{_format_ass_time(seg.end)},"
            f"Default,,0,0,0,,{seg.text}"
        )
    return header + "\n".join(events)


def _format_time(seconds: float, vtt: bool = False) -> str:
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    sep = "." if vtt else ","
    return f"{h:02d}:{m:02d}:{int(s):02d}{sep}{int((s % 1) * 1000):03d}"


def _format_ass_time(seconds: float) -> str:
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    cs = int((s % 1) * 100)
    return f"{h}:{m:02d}:{int(s):02d}.{cs:02d}"
