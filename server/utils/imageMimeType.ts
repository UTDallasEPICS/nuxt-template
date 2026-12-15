export interface ImageType {
  mime: string
  extension: string
}

function matches(bytes: Uint8Array, offset: number, signature: string): boolean {
  if (bytes.length < offset + signature.length) return false

  return [...signature].every((character, index) => bytes[offset + index] === character.charCodeAt(0))
}

/** Detect supported profile-image formats from their contents, not their names. */
export function detectImageType(bytes: Uint8Array): ImageType | undefined {
  if (matches(bytes, 0, '\x89PNG\r\n\x1a\n')) return { mime: 'image/png', extension: '.png' }
  if (matches(bytes, 0, '\xff\xd8\xff')) return { mime: 'image/jpeg', extension: '.jpg' }
  if (matches(bytes, 0, 'GIF87a') || matches(bytes, 0, 'GIF89a')) {
    return { mime: 'image/gif', extension: '.gif' }
  }
  if (matches(bytes, 0, 'RIFF') && matches(bytes, 8, 'WEBP')) {
    return { mime: 'image/webp', extension: '.webp' }
  }
  if (matches(bytes, 4, 'ftyp') && (matches(bytes, 8, 'avif') || matches(bytes, 8, 'avis'))) {
    return { mime: 'image/avif', extension: '.avif' }
  }

  return undefined
}

/** Return the MIME type for a recognized image, or a generic fallback. */
export function imageMimeType(bytes: Uint8Array): string {
  const detected = detectImageType(bytes)
  if (detected) return detected.mime

  return 'application/octet-stream'
}
