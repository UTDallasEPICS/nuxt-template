import 'dotenv/config'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from './schema'

const client = createClient({
  url: process.env.DATABASE_URL!,
  authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
})
const db = drizzle({ client, schema })

async function main() {
  console.log('Start seeding...')

  const existingUser = await db.query.user.findFirst({
    where: (user, { eq }) => eq(user.email, 'seeded-user@email.com'),
  })

  if (!existingUser) {
    const [created] = await db
      .insert(schema.user)
      .values({
        email: 'seeded-user@email.com',
        name: 'Sample Seeded User',
      })
      .returning()
    console.log({ user: created })
  } else {
    console.log({ user: existingUser })
  }

  console.log('Seeding finished.')
}

main()
  .then(() => {
    client.close()
  })
  .catch((e) => {
    console.error(e)
    client.close()
    process.exit(1)
  })
