/**
 * Compresión en el navegador (H-06): máx. 1600 px por lado, WebP ~82 %.
 * Al redibujar en un canvas se pierden los metadatos EXIF, incluida la
 * ubicación GPS que muchos celulares guardan en la foto.
 */
export async function compressImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Tu navegador no permite procesar imágenes");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", quality));
  // Safari antiguo no genera WebP: cae a JPEG.
  if (blob && blob.type === "image/webp") return blob;
  const jpeg = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!jpeg) throw new Error("No se pudo comprimir la imagen");
  return jpeg;
}
