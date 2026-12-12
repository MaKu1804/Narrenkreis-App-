/**
 * Reads a File as a Data URL.
 */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Datei konnte nicht gelesen werden.'));
      }
    };
    reader.onerror = () => reject(new Error('Fehler beim Einlesen der Datei.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an image File via HTMLCanvasElement so it stays comfortably within Firestore document limits.
 */
export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 1280,
  targetMaxBytes = 240_000
): Promise<string> {
  const originalDataUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return originalDataUrl;
  }

  // SVGs are tiny text; keep if already compact
  if (file.type === 'image/svg+xml' && originalDataUrl.length <= targetMaxBytes) {
    return originalDataUrl;
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width <= 0 || height <= 0) {
          resolve(originalDataUrl);
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(originalDataUrl);
          return;
        }

        let currentWidth = width;
        let currentHeight = height;
        let result = originalDataUrl;

        for (let attempt = 0; attempt < 4; attempt++) {
          canvas.width = currentWidth;
          canvas.height = currentHeight;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, currentWidth, currentHeight);
          ctx.drawImage(img, 0, 0, currentWidth, currentHeight);

          const qualities = [0.82, 0.7, 0.56, 0.42];
          for (const q of qualities) {
            result = canvas.toDataURL('image/jpeg', q);
            if (result.length <= targetMaxBytes) {
              resolve(result);
              return;
            }
          }

          currentWidth = Math.max(320, Math.round(currentWidth * 0.75));
          currentHeight = Math.max(320, Math.round(currentHeight * 0.75));
        }

        resolve(result);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Bild konnte nicht verarbeitet werden.'));
    img.src = originalDataUrl;
  });
}

/**
 * Triggers a browser file download from a Data URL via a Blob URL so large files work reliably.
 */
export function triggerDataUrlDownload(
  dataUrl: string,
  fileName: string,
  mimeType = 'application/octet-stream'
): void {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx !== -1) {
      const header = dataUrl.slice(0, commaIdx);
      const body = dataUrl.slice(commaIdx + 1);
      const headerMimeMatch = header.match(/^data:([^;]+)/i);
      const resolvedMime = (headerMimeMatch?.[1] || mimeType).trim() || 'application/octet-stream';
      const isBase64 = /;base64/i.test(header);

      let blob: Blob;
      if (isBase64) {
        const binaryStr = atob(body.replace(/\s+/g, ''));
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: resolvedMime });
      } else {
        blob = new Blob([decodeURIComponent(body)], { type: resolvedMime });
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      return;
    }
  } catch {
    // Fallback to direct link below
  }

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
