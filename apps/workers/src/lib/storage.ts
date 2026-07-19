import cloudinary from "cloudinary";

function stripQuotes(value: string | undefined): string {
  return (value || "").trim().replace(/^["']|["']$/g, "");
}

/**
 * Prefer explicit CLOUDINARY_* credentials.
 * Clear CLOUDINARY_URL afterward so the SDK cannot re-read a stale/mismatched URL.
 */
function configureCloudinary(): void {
  const cloudName = stripQuotes(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = stripQuotes(process.env.CLOUDINARY_API_KEY);
  const apiSecret = stripQuotes(process.env.CLOUDINARY_API_SECRET);
  const cloudinaryUrl = stripQuotes(process.env.CLOUDINARY_URL);

  if (cloudName && apiKey && apiSecret) {
    // Prevent the SDK from auto-loading a conflicting CLOUDINARY_URL.
    delete process.env.CLOUDINARY_URL;
    cloudinary.v2.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
      private_cdn: false,
    });
    return;
  }

  if (cloudinaryUrl) {
    process.env.CLOUDINARY_URL = cloudinaryUrl;
    cloudinary.v2.config({ cloudinary_url: cloudinaryUrl, secure: true });
  }
}

configureCloudinary();

export const CLOUD_NAME =
  cloudinary.v2.config().cloud_name || stripQuotes(process.env.CLOUDINARY_CLOUD_NAME) || "voxstudio";
export const BUCKET = CLOUD_NAME;

function assertCloudinaryConfigured() {
  configureCloudinary();
  const cfg = cloudinary.v2.config();
  if (!cfg.cloud_name || !cfg.api_key || !cfg.api_secret) {
    throw new Error(
      "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in the root .env"
    );
  }
}

function toPublicId(key: string): string {
  return key.replace(/\.[a-z0-9]+$/i, "");
}

export async function uploadBuffer(key: string, data: Buffer, contentType: string) {
  assertCloudinaryConfigured();
  if (!data || data.length === 0) {
    throw new Error("Refusing to upload empty file to Cloudinary");
  }

  const resourceType = contentType.startsWith("video/")
    ? "video"
    : contentType.startsWith("audio/")
      ? "video" // Cloudinary stores audio under the video resource type
      : contentType.startsWith("image/")
        ? "image"
        : "auto";

  return new Promise<void>((resolve, reject) => {
    const stream = cloudinary.v2.uploader.upload_stream(
      { public_id: toPublicId(key), resource_type: resourceType, overwrite: true },
      (error) => {
        if (error) reject(toError(error));
        else resolve();
      }
    );
    stream.end(data);
  });
}

export async function uploadFile(key: string, filePath: string) {
  assertCloudinaryConfigured();
  try {
    await cloudinary.v2.uploader.upload(filePath, {
      public_id: toPublicId(key),
      resource_type: "video",
      chunk_size: 6_000_000,
      overwrite: true,
    });
  } catch (error) {
    throw toError(error);
  }
}

export async function downloadBuffer(key: string): Promise<Buffer> {
  const url = cloudinary.v2.url(toPublicId(key), { secure: true, resource_type: "video" });
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download from Cloudinary: ${response.statusText}`);
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === "string") return new Error(error);
  if (error && typeof error === "object") {
    const maybe = error as { message?: unknown; error?: { message?: unknown } };
    const message = maybe.message || maybe.error?.message || JSON.stringify(error);
    return new Error(String(message));
  }
  return new Error("Upload failed");
}
