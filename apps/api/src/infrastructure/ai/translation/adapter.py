"""Translation adapter — NLLB-200 (local) or DeepL API with singleton model management and chunked processing."""

import asyncio
import hashlib
import os
import time
from typing import Protocol

import httpx

NLLB_LANG_MAP = {
    "en": "eng_Latn", "es": "spa_Latn", "fr": "fra_Latn", "de": "deu_Latn",
    "pt": "por_Latn", "it": "ita_Latn", "nl": "nld_Latn", "pl": "pol_Latn",
    "ru": "rus_Cyrl", "zh": "zho_Hans", "ja": "jpn_Jpan", "ko": "kor_Hang",
    "ar": "ara_Arab", "hi": "hin_Deva", "th": "tha_Thai", "vi": "vie_Latn",
    "km": "khm_Khmr", "id": "ind_Latn", "ms": "zlm_Latn", "tl": "tgl_Latn",
    "ne": "npi_Deva", "bn": "ben_Beng", "ur": "urd_Arab", "fa": "pes_Arab",
    "tr": "tur_Latn", "el": "ell_Grek", "cs": "ces_Latn", "sv": "swe_Latn",
    "da": "dan_Latn", "fi": "fin_Latn", "no": "nob_Latn", "hu": "hun_Latn",
    "ro": "ron_Latn", "uk": "ukr_Cyrl", "bg": "bul_Cyrl", "sr": "srp_Cyrl",
    "hr": "hrv_Latn", "sk": "slk_Latn", "sl": "slv_Latn", "lt": "lit_Latn",
    "lv": "lav_Latn", "et": "est_Latn", "mt": "mlt_Latn", "ga": "gle_Latn",
    "cy": "cym_Latn", "is": "isl_Latn", "mk": "mkd_Cyrl", "sq": "sqi_Latn",
    "hy": "hye_Armn", "ka": "kat_Geor", "he": "heb_Hebr", "am": "amh_Ethi",
    "my": "mya_Mymr", "lo": "lao_Laoo", "mn": "khk_Cyrl", "si": "sin_Sinh",
    "ta": "tam_Taml", "te": "tel_Telu", "kn": "kan_Knda", "ml": "mal_Mlym",
    "gu": "guj_Gujr", "mr": "mar_Deva", "pa": "pan_Guru",
}

class TranslationPort(Protocol):
    async def translate(self, text: str, source_lang: str, target_lang: str) -> str: ...
    async def translate_segments(
        self, segments: list[dict], source_lang: str, target_lang: str
    ) -> list[dict]: ...


class _ModelRegistry:
    _instances: dict[str, object] = {}
    _load_times: dict[str, float] = {}

    @classmethod
    def get_or_create(cls, key: str, factory, force_reload: bool = False):
        if force_reload and key in cls._instances:
            del cls._instances[key]
        if key not in cls._instances:
            cls._instances[key] = factory()
            cls._load_times[key] = time.time()
        return cls._instances[key]

    @classmethod
    def clear_unused(cls, max_idle_seconds: int = 3600):
        now = time.time()
        for key in list(cls._instances.keys()):
            if now - cls._load_times.get(key, 0) > max_idle_seconds:
                del cls._instances[key]
                del cls._load_times[key]


class NLLBTranslationAdapter:
    def __init__(self, model_name: str = "facebook/nllb-200-distilled-600M", device: str = "auto"):
        self.model_name = model_name
        self.device = device
        self.device_num = self._resolve_device()
        self._chunk_size = 10
        self._semaphore = asyncio.Semaphore(2)

    def _resolve_device(self) -> int:
        if self.device == "cpu":
            return -1
        if self.device == "cuda":
            return 0
        try:
            import torch
            return 0 if torch.cuda.is_available() else -1
        except ImportError:
            return -1

    def _get_pipeline(self):
        from transformers import pipeline
        key = f"nllb:{self.model_name}:{self.device}"
        def _load():
            return pipeline(
                "translation",
                model=self.model_name,
                device=self.device_num,
                model_kwargs={"low_cpu_mem_usage": True},
            )
        return _ModelRegistry.get_or_create(key, _load)

    def _map_lang(self, lang: str) -> str:
        return NLLB_LANG_MAP.get(lang, lang)

    async def translate(self, text: str, source_lang: str, target_lang: str) -> str:
        pipe = self._get_pipeline()
        async with self._semaphore:
            result = await asyncio.get_event_loop().run_in_executor(
                None,
                lambda: pipe(
                    text,
                    src_lang=self._map_lang(source_lang),
                    tgt_lang=self._map_lang(target_lang),
                    max_length=512,
                ),
            )
        return result[0]["translation_text"]

    async def translate_segments(self, segments: list[dict], source_lang: str, target_lang: str) -> list[dict]:
        pipe = self._get_pipeline()
        results = []
        for i in range(0, len(segments), self._chunk_size):
            chunk = segments[i:i + self._chunk_size]
            texts = [s.get("text", "") for s in chunk]
            if not any(t.strip() for t in texts):
                for s in chunk:
                    results.append({**s, "text": s.get("text", "")})
                continue

            async with self._semaphore:
                batch_results = await asyncio.get_event_loop().run_in_executor(
                    None,
                    lambda: [
                        pipe(
                            t, src_lang=self._map_lang(source_lang),
                            tgt_lang=self._map_lang(target_lang), max_length=512,
                        )[0]["translation_text"]
                        if t.strip() else t
                        for t in texts
                    ],
                )
            for j, seg in enumerate(chunk):
                results.append({**seg, "text": batch_results[j]})

        return results


class DeepLAdapter:
    def __init__(self, api_key: str | None = None):
        self.api_key = api_key or os.environ.get("DEEPL_API_KEY", "")
        if not self.api_key:
            raise ValueError("DEEPL_API_KEY environment variable required")
        self._client = httpx.AsyncClient(timeout=30.0)
        self._chunk_size = 50

    async def translate(self, text: str, source_lang: str, target_lang: str) -> str:
        params = {"auth_key": self.api_key, "text": text, "target_lang": target_lang.upper()}
        if source_lang and source_lang != "auto":
            params["source_lang"] = source_lang.upper()
        resp = await self._client.post("https://api-free.deepl.com/v2/translate", data=params)
        resp.raise_for_status()
        return resp.json()["translations"][0]["text"]

    async def translate_segments(self, segments: list[dict], source_lang: str, target_lang: str) -> list[dict]:
        results = []
        for i in range(0, len(segments), self._chunk_size):
            chunk = segments[i:i + self._chunk_size]
            tasks = []
            for seg in chunk:
                text = seg.get("text", "")
                if not text.strip():
                    results.append({**seg, "text": text})
                    continue
                params = {"auth_key": self.api_key, "text": text, "target_lang": target_lang.upper()}
                if source_lang and source_lang != "auto":
                    params["source_lang"] = source_lang.upper()
                tasks.append(self._client.post("https://api-free.deepl.com/v2/translate", data=params))

            if tasks:
                responses = await asyncio.gather(*tasks, return_exceptions=True)
                for j, resp in enumerate(responses):
                    seg = chunk[j]
                    if isinstance(resp, Exception):
                        results.append({**seg, "text": seg.get("text", "")})
                    else:
                        data = resp.json()
                        results.append({**seg, "text": data["translations"][0]["text"]})
        return results


class CachedTranslationAdapter:
    def __init__(self, inner: TranslationPort):
        self._inner = inner
        self._cache: dict[str, str] = {}
        self._max_cache = 10000

    def _cache_key(self, text: str, source: str, target: str) -> str:
        return hashlib.md5(f"{text}:{source}:{target}".encode()).hexdigest()

    async def translate(self, text: str, source_lang: str, target_lang: str) -> str:
        key = self._cache_key(text, source_lang, target_lang)
        if key in self._cache:
            return self._cache[key]
        result = await self._inner.translate(text, source_lang, target_lang)
        if len(self._cache) < self._max_cache:
            self._cache[key] = result
        return result

    async def translate_segments(self, segments: list[dict], source_lang: str, target_lang: str) -> list[dict]:
        return await self._inner.translate_segments(segments, source_lang, target_lang)


_adapter_singleton: TranslationPort | None = None


def get_translation_adapter(adapter_type: str = "nllb") -> TranslationPort:
    global _adapter_singleton
    if _adapter_singleton is not None:
        return _adapter_singleton

    if adapter_type == "deepl":
        inner: TranslationPort = DeepLAdapter()
    elif adapter_type == "nllb-large":
        inner = NLLBTranslationAdapter(model_name="facebook/nllb-200-distilled-1.3B")
    else:
        inner = NLLBTranslationAdapter()

    _adapter_singleton = CachedTranslationAdapter(inner)
    return _adapter_singleton
