import { defineConfig } from 'drizzle-kit'

const url = process.env.DATABASE_URL!
const isLocalFile = url.startsWith('file:')

export default defineConfig({
  schema: './server/db/schema.ts',
  out: './drizzle',
  dialect: isLocalFile ? 'sqlite' : 'turso',
  dbCredentials: isLocalFile
    ? { url }
    : { url, authToken: process.env.DATABASE_AUTH_TOKEN },
})
