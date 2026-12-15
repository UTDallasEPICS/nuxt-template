import fs from 'node:fs'
import path from 'node:path'
import { db } from '../../../utils/db'
import { user } from '../../../db/schema'
import { imageMimeType } from '../../../utils/imageMimeType'
import { eq } from 'drizzle-orm'

export default defineEventHandler(async (event) => {
  // Auth is enforced by the gateway (server/middleware/auth.ts).
  const userId = getRouterParam(event, 'id')

  if (!userId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing userId' })
  }

  const [record] = await db.select({ image: user.image }).from(user).where(eq(user.id, userId))

  const imagePath = record?.image

  const filePath = path.join(
    process.env.UPLOAD_STORAGE_PATH || 'public/images',
    imagePath || 'null'
  )

  if (!fs.existsSync(filePath)) {
    throw createError({ statusCode: 404, statusMessage: 'File not found' })
  }

  // Files are stored without an extension. Read just the file signature to
  // determine the response type without relying on a runtime package import.
  const descriptor = fs.openSync(filePath, 'r')
  const header = Buffer.alloc(16)
  let bytesRead: number

  try {
    bytesRead = fs.readSync(descriptor, header, 0, header.length, 0)
  } finally {
    fs.closeSync(descriptor)
  }

  setHeader(event, 'Content-Type', imageMimeType(header.subarray(0, bytesRead)))

  const fileStream = fs.createReadStream(filePath)

  return sendStream(event, fileStream)
})
