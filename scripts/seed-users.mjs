import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'

function loadBackendUrl() {
  if (process.env.AMPLIFY_BACKEND_URL) return process.env.AMPLIFY_BACKEND_URL
  try {
    const local = JSON.parse(readFileSync(resolve(process.cwd(), 'amplify.local.json'), 'utf8'))
    return local?.local?.endpoint
  } catch {
    return null
  }
}

const backendUrl = loadBackendUrl()
if (!backendUrl) {
  console.error('AMPLIFY_BACKEND_URL not set and amplify.local.json not found. Run `aws amplifygen3 local run` first.')
  process.exit(1)
}

const password = process.env.DEMO_SEED_PASSWORD || 'demo1234'
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth` })

const DEMO_USERS = [
  { email: 'treasurer@tankerproof.demo', name: 'Meera Kulkarni' },
  { email: 'guard@tankerproof.demo', name: 'Ramesh Patil' },
  { email: 'judge@tankerproof.demo', name: 'Hackathon Judge' },
]

for (const u of DEMO_USERS) {
  const { data: found } = await admin.listUsers({
    search: { field: 'email', value: u.email },
    limit: 5,
  })
  const exists = found?.users?.find((x) => (x.email ?? '').toLowerCase() === u.email)
  if (exists) {
    console.log(`User already exists: ${u.email}`)
    continue
  }
  const { error } = await admin.createUser({
    email: u.email,
    password,
    name: u.name,
  })
  if (error) {
    console.error(`Failed to create ${u.email}:`, error.message)
    process.exit(1)
  }
  console.log(`Created user: ${u.email}`)
}
