"""Face analysis adapter — MediaPipe (on-device) implementation."""

import os
from typing import Protocol

import numpy as np

from src.domain.face_analysis import (
    AgeGroup,
    BoundingBox,
    Emotion,
    FaceAnalysisResult,
    FaceDetection,
    FaceTrack,
    Gender,
)


class FaceAnalysisPort(Protocol):
    async def analyze_video(self, video_path: str, frame_sample_rate: float = 1.0) -> FaceAnalysisResult: ...
    async def analyze_frame(self, frame_data: bytes) -> list[FaceDetection]: ...


class MediaPipeFaceAdapter:
    def __init__(self):
        self._face_detection = None
        self._face_mesh = None

    def _lazy_init(self):
        if self._face_detection is not None:
            return
        import mediapipe.python.solutions.face_detection as fd
        import mediapipe.python.solutions.face_mesh as fm
        self._face_detection = fd.FaceDetection(model_selection=1, min_detection_confidence=0.5)
        self._face_mesh = fm.FaceMesh(static_image_mode=False, max_num_faces=10, min_detection_confidence=0.5)

    async def analyze_video(self, video_path: str, frame_sample_rate: float = 1.0) -> FaceAnalysisResult:
        import asyncio
        import cv2

        self._lazy_init()
        cap = cv2.VideoCapture(video_path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = total_frames / fps if fps > 0 else 0

        frame_interval = max(1, int(fps / frame_sample_rate))
        all_detections: list[FaceDetection] = []
        frame_idx = 0

        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if frame_idx % frame_interval != 0:
                frame_idx += 1
                continue

            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = self._face_detection.process(rgb)

            if results.detections:
                h, w, _ = frame.shape
                for detection in results.detections:
                    bbox = detection.location_data.relative_bounding_box
                    timestamp = frame_idx / fps
                    all_detections.append(
                        FaceDetection(
                            face_id=f"face_{frame_idx}",
                            timestamp_sec=timestamp,
                            bbox=BoundingBox(
                                x=bbox.xmin, y=bbox.ymin,
                                width=bbox.width, height=bbox.height,
                                confidence=detection.score[0],
                            ),
                            confidence=detection.score[0],
                        )
                    )
            frame_idx += 1

        cap.release()
        tracks = self._build_tracks(all_detections)
        return FaceAnalysisResult(
            total_faces=len(all_detections),
            total_tracks=len(tracks),
            tracks=tracks,
            detections=all_detections,
            duration_analyzed_sec=duration,
        )

    async def analyze_frame(self, frame_data: bytes) -> list[FaceDetection]:
        import cv2
        self._lazy_init()
        nparr = np.frombuffer(frame_data, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if frame is None:
            return []
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = self._face_detection.process(rgb)
        detections: list[FaceDetection] = []
        if results.detections:
            for i, detection in enumerate(results.detections):
                bbox = detection.location_data.relative_bounding_box
                detections.append(
                    FaceDetection(
                        face_id=f"face_{i}",
                        timestamp_sec=0.0,
                        bbox=BoundingBox(x=bbox.xmin, y=bbox.ymin, width=bbox.width, height=bbox.height, confidence=detection.score[0]),
                        confidence=detection.score[0],
                    )
                )
        return detections

    def _build_tracks(self, detections: list[FaceDetection]) -> list[FaceTrack]:
        if not detections:
            return []
        face_ids = list({d.face_id for d in detections})
        tracks = []
        for i, fid in enumerate(face_ids[:20]):
            face_dets = [d for d in detections if d.face_id == fid]
            timestamps = [d.timestamp_sec for d in face_dets]
            tracks.append(
                FaceTrack(
                    track_id=f"track_{i}",
                    face_id=fid,
                    detections=face_dets,
                    appearance_start_sec=min(timestamps) if timestamps else None,
                    appearance_end_sec=max(timestamps) if timestamps else None,
                )
            )
        return tracks


class InsightFaceAdapter:
    def __init__(self):
        self._model = None

    def _lazy_init(self):
        if self._model is not None:
            return
        import insightface
        self._model = insightface.app.FaceAnalysis()
        self._model.prepare(ctx_id=0)

    async def analyze_video(self, video_path: str, frame_sample_rate: float = 1.0) -> FaceAnalysisResult:
        import asyncio
        import cv2
        self._lazy_init()
        cap = cv2.VideoCapture(video_path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = total_frames / fps if fps > 0 else 0
        frame_interval = max(1, int(fps / frame_sample_rate))
        all_detections: list[FaceDetection] = []
        frame_idx = 0

        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if frame_idx % frame_interval != 0:
                frame_idx += 1
                continue
            timestamp = frame_idx / fps
            faces = self._model.get(frame)
            for i, face in enumerate(faces):
                bbox = face.bbox
                det = FaceDetection(
                    face_id=f"face_{frame_idx}_{i}",
                    timestamp_sec=timestamp,
                    bbox=BoundingBox(
                        x=bbox[0] / frame.shape[1],
                        y=bbox[1] / frame.shape[0],
                        width=(bbox[2] - bbox[0]) / frame.shape[1],
                        height=(bbox[3] - bbox[1]) / frame.shape[0],
                        confidence=float(face.det_score),
                    ),
                    confidence=float(face.det_score),
                    gender=Gender.MALE if face.sex == 1 else Gender.FEMALE if face.sex == 0 else None,
                    gender_confidence=float(abs(face.sex - 0.5) * 2) if face.sex is not None else None,
                    age_group=self._map_age(face.age),
                    age_confidence=0.7,
                )
                all_detections.append(det)
            frame_idx += 1

        cap.release()
        tracks = self._build_tracks(all_detections)
        return FaceAnalysisResult(
            total_faces=len(all_detections),
            total_tracks=len(tracks),
            tracks=tracks,
            detections=all_detections,
            duration_analyzed_sec=duration,
        )

    async def analyze_frame(self, frame_data: bytes) -> list[FaceDetection]:
        import cv2
        self._lazy_init()
        nparr = np.frombuffer(frame_data, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if frame is None:
            return []
        faces = self._model.get(frame)
        detections = []
        for i, face in enumerate(faces):
            bbox = face.bbox
            detections.append(
                FaceDetection(
                    face_id=f"face_{i}",
                    timestamp_sec=0.0,
                    bbox=BoundingBox(
                        x=bbox[0] / frame.shape[1], y=bbox[1] / frame.shape[0],
                        width=(bbox[2] - bbox[0]) / frame.shape[1],
                        height=(bbox[3] - bbox[1]) / frame.shape[0],
                        confidence=float(face.det_score),
                    ),
                    confidence=float(face.det_score),
                    gender=Gender.MALE if face.sex == 1 else Gender.FEMALE if face.sex == 0 else None,
                    age_group=self._map_age(face.age),
                )
            )
        return detections

    def _map_age(self, age: float) -> AgeGroup | None:
        if age < 13:
            return AgeGroup.CHILD
        elif age < 19:
            return AgeGroup.TEEN
        elif age < 36:
            return AgeGroup.YOUNG_ADULT
        elif age < 56:
            return AgeGroup.ADULT
        return AgeGroup.SENIOR

    def _build_tracks(self, detections: list[FaceDetection]) -> list[FaceTrack]:
        if not detections:
            return []
        face_ids = list({d.face_id.split("_")[0] + "_" + d.face_id.split("_")[1] for d in detections})
        tracks = []
        for i, fid in enumerate(set(fid for fid in face_ids)):
            face_dets = [d for d in detections if d.face_id.startswith(fid)]
            timestamps = [d.timestamp_sec for d in face_dets]
            genders = [d.gender for d in face_dets if d.gender]
            emotions = [d.emotion for d in face_dets if d.emotion]
            tracks.append(
                FaceTrack(
                    track_id=f"track_{i}",
                    face_id=fid,
                    detections=face_dets,
                    dominant_gender=max(set(genders), key=genders.count) if genders else None,
                    appearance_start_sec=min(timestamps) if timestamps else None,
                    appearance_end_sec=max(timestamps) if timestamps else None,
                )
            )
        return tracks


def get_face_adapter(adapter_type: str = "mediapipe") -> FaceAnalysisPort:
    if adapter_type == "insightface":
        return InsightFaceAdapter()
    return MediaPipeFaceAdapter()
