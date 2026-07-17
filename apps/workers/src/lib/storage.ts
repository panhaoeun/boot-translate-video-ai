import cloudinary from "cloudinary";

cloudinary.v2.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "",
  api_key: process.env.CLOUDINARY_API_KEY || "",
  api_secret: process.env.CLOUDINARY_API_SECRET || "",
  secure: true,
});

export const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "";
export const BUCKET = CLOUD_NAME;

export async function uploadBuffer(key: string, data: Buffer, contentType: string) {
  return new Promise<void>((resolve, reject) => {
    const stream = cloudinary.v2.uploader.upload_stream(
      { public_id: key, resource_type: "auto" },
      (error) => {
        if (error) reject(error);
        else resolve();
      }
    );
    stream.end(data);
  });
}

export async function downloadBuffer(key: string): Promise<Buffer> {
  const url = cloudinary.v2.url(key, { secure: true, resource_type: "auto" });
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download from Cloudinary: ${response.statusText}`);
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
