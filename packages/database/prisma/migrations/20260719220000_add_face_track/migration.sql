-- CreateTable
CREATE TABLE "FaceTrack" (
    "id" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "faceId" TEXT NOT NULL,
    "dominantGender" TEXT,
    "dominantAgeGroup" TEXT,
    "dominantEmotion" TEXT,
    "appearanceStart" DOUBLE PRECISION,
    "appearanceEnd" DOUBLE PRECISION,
    "detections" JSONB,
    "confidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceTrack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FaceTrack_videoId_idx" ON "FaceTrack"("videoId");
CREATE INDEX "FaceTrack_projectId_idx" ON "FaceTrack"("projectId");

-- AddForeignKey
ALTER TABLE "FaceTrack" ADD CONSTRAINT "FaceTrack_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceTrack" ADD CONSTRAINT "FaceTrack_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
