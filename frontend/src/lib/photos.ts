/**
 * Browser-side photo shrinking. A Vercel function accepts at most ~4.5 MB per request, so a
 * photo bigger than that is redrawn as a JPEG (max 2400 px on the long side, lowering quality
 * until it fits). Smaller photos are sent untouched. The canvas copies pixels only, so EXIF
 * data such as GPS location is dropped from shrunk photos.
 */
/** An error whose message is meant for the person (the admin kit shows it as is). */
export class UserFacingError extends Error {
  name = "UserFacingError";
}

export const MAX_UPLOAD_BYTES = 3.5 * 1024 * 1024; // leaves room for the multipart wrapping

export async function fitForUpload(file: File): Promise<File> {
  if (file.size <= MAX_UPLOAD_BYTES) return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UserFacingError(`"${file.name}" is too large and this browser can't shrink it. Please choose a photo under 3.5 MB.`);
  }
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  for (const q of [0.88, 0.8, 0.7, 0.6]) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  }
  throw new UserFacingError(`"${file.name}" is still too large after shrinking. Please choose a smaller photo.`);
}
