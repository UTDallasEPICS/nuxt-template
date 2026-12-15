import { spawn } from 'node:child_process'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { parse } from 'dotenv'

const bucket = process.env.NPTS_ENV_BUCKET
const key = process.env.NPTS_ENV_KEY

if (!bucket || !key) {
  throw new Error('NPTS_ENV_BUCKET and NPTS_ENV_KEY must be configured')
}

const s3 = new S3Client({})
const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))

if (!response.Body) {
  throw new Error(`Environment object s3://${bucket}/${key} had no body`)
}

const envFromS3 = parse(await response.Body.transformToString())
for (const [name, value] of Object.entries(envFromS3)) {
  // Lambda's explicit EFS paths take precedence over legacy ECS values in the
  // shared env file; the remaining app secrets/config come from S3.
  if (process.env[name] === undefined) {
    process.env[name] = value
  }
}

const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: process.env,
  stdio: 'inherit',
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.kill(signal))
}

server.once('error', (error) => {
  console.error('Failed to start Nuxt server:', error)
  process.exitCode = 1
})

server.once('exit', (code, signal) => {
  if (signal) {
    process.exitCode = 1
  } else {
    process.exitCode = code ?? 1
  }
})
