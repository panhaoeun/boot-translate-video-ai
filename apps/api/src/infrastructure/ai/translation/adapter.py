"""Translation adapter."""

import asyncio
from typing import Protocol


class TranslationPort(Protocol):
    async def translate(self, text: str, source_lang: str, target_lang: str) -> str: ...
    async def translate_segments(
        self, segments: list[dict], source_lang: str, target_lang: str
    ) -> list[dict]: ...


class TranslationStubAdapter:
    async def translate(self, text: str, source_lang: str, target_lang: str) -> str:
        await asyncio.sleep(0.2)
        return f"[{target_lang}] {text}"

    async def translate_segments(
        self, segments: list[dict], source_lang: str, target_lang: str
    ) -> list[dict]:
        await asyncio.sleep(0.3)
        return [
            {**seg, "text": f"[{target_lang}] {seg.get('text', '')}"}
            for seg in segments
        ]


class DeepLAdapter:
    def __init__(self, api_key: str) -> None:
        self.api_key = api_key

    async def translate(self, text: str, source_lang: str, target_lang: str) -> str:
        raise NotImplementedError("Configure DEEPL_API_KEY")

    async def translate_segments(
        self, segments: list[dict], source_lang: str, target_lang: str
    ) -> list[dict]:
        raise NotImplementedError("Configure DEEPL_API_KEY")


def get_translation_adapter(adapter_type: str = "stub") -> TranslationPort:
    if adapter_type == "deepl":
        return DeepLAdapter("")
    return TranslationStubAdapter()
