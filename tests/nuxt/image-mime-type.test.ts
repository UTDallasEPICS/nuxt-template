import { describe, expect, it } from 'vitest'
import { detectImageType, imageMimeType } from '../../server/utils/imageMimeType'

function signature(value: string): Uint8Array {
  return Uint8Array.from(value, character => character.charCodeAt(0))
}

describe('imageMimeType', () => {
  it.each([
    ['PNG', '\x89PNG\r\n\x1a\n', 'image/png', '.png'],
    ['JPEG', '\xff\xd8\xff', 'image/jpeg', '.jpg'],
    ['GIF', 'GIF89a', 'image/gif', '.gif'],
    ['WebP', 'RIFF\x00\x00\x00\x00WEBP', 'image/webp', '.webp'],
    ['AVIF', '\x00\x00\x00\x00ftypavif', 'image/avif', '.avif'],
  ])('detects %s from its file signature', (_format, data, mime, extension) => {
    const bytes = signature(data)
    expect(detectImageType(bytes)).toEqual({ mime, extension })
    expect(imageMimeType(bytes)).toBe(mime)
  })

  it('uses a generic type for unrecognized signatures', () => {
    const bytes = signature('unknown')
    expect(detectImageType(bytes)).toBeUndefined()
    expect(imageMimeType(bytes)).toBe('application/octet-stream')
  })
})
