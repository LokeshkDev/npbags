'use client';

/**
 * Shared helpers for capturing photos from a webcam / phone camera and
 * preparing them for the existing multipart upload endpoints.
 */

export function isSecureCameraContext() {
  if (typeof window === 'undefined') return false;
  const host = window.location?.hostname || '';
  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  return Boolean(window.isSecureContext) || isLocalhost;
}

export function isCameraSupported() {
  if (typeof navigator === 'undefined') return false;
  return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile|windows phone/i.test(navigator.userAgent || '');
}

export function getCameraErrorMessage(error) {
  const name = error?.name || '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Allow camera access in your browser, or upload a photo instead.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device. You can upload a photo instead.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera is already in use by another app. Close it and try again.';
    case 'OverconstrainedError':
      return 'The requested camera is not available. Try switching cameras.';
    case 'SecurityError':
      return 'Camera access requires HTTPS. Open the admin panel over HTTPS or use file upload.';
    default:
      return error?.message || 'Could not open the camera. Please try again or upload a photo.';
  }
}

function makeFileName(originalName = 'photo', ext = '.jpg') {
  const base = String(originalName).replace(/\.[^.]+$/, '') || 'photo';
  return `${base}-${Date.now()}${ext}`;
}

function fitWithin(width, height, maxDim) {
  if (!width || !height) return { width: 0, height: 0 };
  if (width <= maxDim && height <= maxDim) return { width, height };
  const ratio = Math.min(maxDim / width, maxDim / height);
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.88) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the captured image.'))),
      type,
      quality
    );
  });
}

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to the HTMLImageElement path below.
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image could not be read.'));
    };
    img.src = url;
  });
}

/**
 * Downscale/compress a picked image so photos and banners always fit cleanly
 * under strict reverse-proxy upload limits (e.g. Nginx default 1MB limit) and
 * the server's 10MB multipart limit. SVG/GIF are passed through untouched.
 */
export async function compressImageFile(
  file,
  { maxDim = 1600, quality = 0.85, maxBytes = 850 * 1024 } = {}
) {
  if (!file || typeof document === 'undefined') return file;
  const type = file.type || '';
  if (!type.startsWith('image/') || type === 'image/svg+xml' || type === 'image/gif') {
    return file;
  }
  if (file.size && file.size <= maxBytes && (type === 'image/jpeg' || type === 'image/webp')) {
    return file;
  }

  try {
    const bitmap = await loadBitmap(file);
    const sourceW = bitmap.width || bitmap.naturalWidth || 0;
    const sourceH = bitmap.height || bitmap.naturalHeight || 0;
    if (!sourceW || !sourceH) {
      if (typeof bitmap.close === 'function') bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (typeof bitmap.close === 'function') bitmap.close();
      return file;
    }

    // Prefer WebP (preserves alpha & compresses smaller), fall back to JPEG
    const dims = [maxDim, Math.min(maxDim, 1280), Math.min(maxDim, 1024), 800];
    const qualities = [quality, 0.76, 0.65, 0.52];
    let bestBlob = null;
    let bestExt = '.webp';

    for (const dim of dims) {
      const { width, height } = fitWithin(sourceW, sourceH, dim);
      if (!width || !height) continue;
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      for (const q of qualities) {
        let blob = await canvasToBlob(canvas, 'image/webp', q).catch(() => null);
        let ext = '.webp';
        if (!blob || blob.type !== 'image/webp') {
          blob = await canvasToBlob(canvas, 'image/jpeg', q);
          ext = '.jpg';
        }
        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;
          bestExt = ext;
        }
        if (blob.size <= maxBytes) {
          if (typeof bitmap.close === 'function') bitmap.close();
          return new File([blob], makeFileName(file.name, ext), {
            type: blob.type || (ext === '.webp' ? 'image/webp' : 'image/jpeg'),
            lastModified: Date.now()
          });
        }
      }
    }

    if (typeof bitmap.close === 'function') bitmap.close();
    if (bestBlob && bestBlob.size < file.size) {
      return new File([bestBlob], makeFileName(file.name, bestExt), {
        type: bestBlob.type || 'image/jpeg',
        lastModified: Date.now()
      });
    }
    return file;
  } catch {
    return file;
  }
}

/**
 * Grab the current video frame as a compressed JPEG File.
 */
export async function captureVideoFrame(video, { maxDim = 1600, quality = 0.88 } = {}) {
  if (!video || typeof document === 'undefined') {
    throw new Error('Camera preview is not ready yet.');
  }
  const sourceW = video.videoWidth || 0;
  const sourceH = video.videoHeight || 0;
  if (!sourceW || !sourceH) {
    throw new Error('Camera preview is not ready yet.');
  }

  const { width, height } = fitWithin(sourceW, sourceH, maxDim);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not capture the photo.');
  ctx.drawImage(video, 0, 0, width, height);

  const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  return new File([blob], makeFileName('camera', '.jpg'), {
    type: 'image/jpeg',
    lastModified: Date.now()
  });
}
