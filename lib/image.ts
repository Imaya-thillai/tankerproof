export const PHOTO_MAX_EDGE = 1600
const JPEG_QUALITY = 0.82

interface DecodedImage {
  image: CanvasImageSource
  width: number
  height: number
  release: () => void
}

async function decode(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return {
        image: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      }
    } catch {
      // Some browsers refuse createImageBitmap for certain camera files; the <img> path handles those.
    }
  }

  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('This photo could not be opened. Try taking it again.'))
      img.src = url
    })
    return {
      image: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

/** Downscales a camera photo so its longest edge is at most 1600 px and returns a JPEG blob. */
export async function resizePhoto(file: Blob, maxEdge = PHOTO_MAX_EDGE, quality = JPEG_QUALITY): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('That file is not a photo.')
  }

  const decoded = await decode(file)
  try {
    const longest = Math.max(decoded.width, decoded.height)
    if (!longest) throw new Error('This photo appears to be empty.')
    const scale = Math.min(1, maxEdge / longest)
    const width = Math.max(1, Math.round(decoded.width * scale))
    const height = Math.max(1, Math.round(decoded.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot prepare photos.')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded.image, 0, 0, width, height)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) throw new Error('This browser could not compress the photo.')
    return blob
  } finally {
    decoded.release()
  }
}
