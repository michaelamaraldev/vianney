const COMPRESSIBLE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_UNCOMPRESSED_BYTES = 400 * 1024;
const MAX_DIMENSION_PX = 1600;
const JPEG_QUALITY = 0.82;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Não foi possível ler a imagem para compressão."));
    };

    img.src = url;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

function toJpegFileName(originalName: string): string {
  const base = originalName.replace(/\.[^/.]+$/, "");
  return `${base || "anexo"}.jpg`;
}

/**
 * Mantém PDFs e demais arquivos intactos.
 * Para imagens JPEG/PNG/WebP maiores que 400 KB ou > 1600px,
 * redimensiona via <canvas> (máx. 1600px) e reencoda em image/jpeg (0.82),
 * retornando o File comprimido se ficar menor que o original.
 */
export async function compressImageIfNeeded(file: File): Promise<File> {
  if (!COMPRESSIBLE_MIME_TYPES.has(file.type)) {
    return file;
  }

  try {
    const img = await loadImage(file);
    const { naturalWidth: width, naturalHeight: height } = img;

    const exceedsDimensions = width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX;
    const exceedsSize = file.size > MAX_UNCOMPRESSED_BYTES;

    if (!exceedsDimensions && !exceedsSize) {
      return file;
    }

    const scale = exceedsDimensions
      ? Math.min(MAX_DIMENSION_PX / width, MAX_DIMENSION_PX / height)
      : 1;
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    // Fundo branco evita transparências ficarem pretas ao converter PNG/WebP para JPEG
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await canvasToJpegBlob(canvas, JPEG_QUALITY);
    if (!blob || blob.size >= file.size) {
      return file;
    }

    return new File([blob], toJpegFileName(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}
