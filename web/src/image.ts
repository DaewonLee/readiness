// Shrinks a photo in the browser before upload: a 1600px JPEG for viewing and a small
// thumbnail for lists. A phone photo of several MB becomes a few hundred KB.

const FULL_SIZE = 1600;
const THUMB_SIZE = 360;

export interface PreparedImage {
  image: string;
  thumb: string;
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return { image: render(img, FULL_SIZE, 0.82), thumb: render(img, THUMB_SIZE, 0.72) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This picture can't be read. Try a JPEG or PNG photo."));
    img.src = url;
  });
}

function render(img: HTMLImageElement, maxSide: number, quality: number): string {
  // Browsers apply the photo's rotation (EXIF orientation) when drawing an <img>.
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot process photos.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
