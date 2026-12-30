# TankerProof

**Live app:** https://tankerproof.amplify.app/  
**Competition:** AWS Amplify your Ideas Competition (`#commercial-potential`, `#AWSAmplifyCompetition`)  
**Demo video:** *Upload `docs/video/tankerproof-demo.mp4` to YouTube and paste the public link here*  
**Builder Center article:** [docs/ARTICLE.md](docs/ARTICLE.md)

Apartment associations pay for tanker water by the trip and have no reliable proof of short deliveries. **TankerProof** lets the gate guard capture dip-pole level photos before and after unloading, computes exact litres received on the server, cross-checks the pole readings with an image-capable **Amazon Bedrock** model, and sends the vendor a single-use receipt link to accept or dispute.

### Why It Matters (Simple ROI Math)
A typical 100-flat apartment society ordering **30 tankers/month** at **10,000 L billed** spends heavily on water. When deliveries average just **10% short**:
- **30,000 L/month** (300,000+ L/year) is billed but never enters the sump.
- **TankerProof** costs **~\$0.25 – \$1.55/month** to operate in `ap-south-1` on the AWS Amplify Gen 3 free tier — paying for itself on the very first caught short load.


Built on **Next.js 16 (App Router)** and **AWS Amplify Gen 3** (`aws amplifygen3`, PostgreSQL with Row-Level Security, Better Auth, private S3 bucket, Amazon Bedrock in `ap-south-1`), scaffolded and verified using the official **AWS Agent Toolkit `aws-amplify` (v3) skill**.

---

## Agent Toolkit Proof
This project was built using the official Amplify Gen 3 skill installed via the AWS Agent Toolkit CLI:
```bash
aws --version                          # aws-cli/2.44.8
aws agent-toolkit update-skill --skill-name aws-amplify
# Updated aws-amplify (v3)
```

---

## Architecture

```mermaid
flowchart LR
  Guard["Guard / Treasurer / Judge (Browser)"] --> Next["Next.js SSR Route Handlers (Amplify Gen 3)"]
  Vendor["Vendor Receipt Link (/r/:token)"] --> Next
  Next --> Auth["Amplify Gen 3 Auth (Better Auth)"]
  Next --> DB["Amplify PostgreSQL (RLS + Immutability Trigger)"]
  Next --> S3["Private S3 Bucket (5-min Presigned URLs)"]
  Guard -- "PUT photo (<= 8 MB)" --> S3
  Next --> Bedrock["Amazon Bedrock (Converse API, ap-south-1)"]
  GHA["GitHub Actions (Daily Cron)"] --> Health["GET /api/health"]
  Health --> DB
```

### Key Rules Enforced Server-Side
- **Server computes litres:** `lengthM * widthM * (afterCm - beforeCm) / 100 * 1000`. Client-sent totals are ignored.
- **Strict validation:** `afterCm` must exceed `beforeCm` (`422` otherwise); bounds checked on tank, level, and billed volume.
- **Shortfall threshold:** marked `short` when shortfall exceeds **5%** of billed volume.
- **AI cross-check:** Bedrock reads both dip-pole photos via the Converse API (`maxTokens: 256`, `temperature: 0`). If Bedrock fails or its reading differs from the guard's typed level by **more than 2 cm**, status becomes `needs_review`. The typed value is **never overwritten**.
- **Immutable readings:** enforced by both conditional SQL updates and a PostgreSQL trigger (`private.check_delivery_integrity`).
- **Single-use vendor tokens:** 32 random bytes, **only SHA-256 hash stored** in Postgres (`token_hash` excluded from `authenticated` column grants), one reply only, expires in **14 days**, backed by persistent rate limiting (`public.token_rate_limit`).
- **Private S3 storage:** 5-minute presigned PUT/GET URLs, allowed MIME types (`image/jpeg`, `image/png`, `image/webp`), max 8 MB, SSE-S3 encryption, and CORS restricted to `https://tankerproof.amplify.app`.
- **Least-privilege IAM:** Amplify Gen 3 `scoped` role permissions mode, zero access keys in code or repo.

---

## Database Schema & RLS

Tables in `public` (migrations in `migrations/`):
- `society(id, name)`
- `member(society_id, user_id, role guard|treasurer)`
- `tank(id, society_id, length_m, width_m, depth_cm)`
- `vendor(id, society_id, name, phone)`
- `delivery(id, society_id, tank_id, vendor_id, billed_l, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, pump_off, received_l, short_l, short_pct, status, token_hash, token_expires_at, token_used_at, vendor_reply, billed_at)`
- `token_rate_limit(bucket_key, window_start, hit_count)` *(server-only; no `anon` or `authenticated` grants)*

Every table has **Row-Level Security enabled** and explicit grants (`anon` has zero access):
- Members can read only their own `society_id` rows (non-recursive helpers live in `private` schema).
- Only `treasurer` can insert/update/delete `tank`, `vendor`, and `member` rows.
- `delivery` is read-only to `authenticated` with column-level grants that hide `token_hash`. All writes go through validated server route handlers.

---

## Local Setup

### Prerequisites
- Node.js >= 22.12, `pnpm` 12+
- AWS CLI v2 (`>= 2.43.0` for `aws amplifygen3`)
- Docker Desktop running

### Steps
```bash
pnpm install

# Start the local Amplify Gen 3 stack (Postgres + Better Auth + Mailpit + Next.js dev server)
aws amplifygen3 local run

# In a second terminal: create demo auth users & apply idempotent seed data
node scripts/seed-users.mjs
aws amplifygen3 local backend seed
```

Copy `.env.example` to `.env.local` if running outside `local run`. `NEXT_PUBLIC_USE_MOCK=false` is enabled in `.env.example` because all real `/api/*` routes pass the test suite.

### Demo Login Accounts (Seed Data)

| Role | Email | Password | Access |
| --- | --- | --- | --- |
| **Judge (limited rights)** | `judge@tankerproof.demo` | `demo1234` *(or `DEMO_SEED_PASSWORD`)* | `guard` role — can record/inspect deliveries; cannot change society setup, tanks, vendors, or list the full treasurer register (`403`). |
| **Guard** | `guard@tankerproof.demo` | `demo1234` | Same as above. |
| **Treasurer** | `treasurer@tankerproof.demo` | `demo1234` | Full society setup, vendor/tank management, deliveries register, and vendor receipt link generation. |

---

## Tests

```bash
# Unit tests (45 tests: calculation, AI tolerance/failure, vendor tokens, delivery flow)
pnpm test

# Type-check & production build
pnpm typecheck
pnpm build

# Full integration suite (9 live checks: health check, 2-society RLS isolation, immutability, single-use tokens)
node scripts/verify-backend.mjs
```

---

## Deploy & Seed Live Environment (`ap-south-1`)

```bash
# 1. Create app with least-privilege scoped IAM role (default)
aws amplifygen3 create --name tankerproof --region ap-south-1 --role-permissions-mode scoped

# 2. Connect private S3 bucket and Bedrock image-capable model
aws amplifygen3 integration connect s3 --name uploads --id <YOUR_PRIVATE_BUCKET> --env preview
aws amplifygen3 integration connect bedrock --name dip_pole_ai --arn <MODEL_OR_PROFILE_ARN> --env preview

# 3. Deploy to preview (default environment)
aws amplifygen3 deploy

# 4. Seed demo users + sample society in the deployed environment (replace preview with production when live)
printf %s "demo1234" | aws amplifygen3 backend user create --env preview --email judge@tankerproof.demo --name "Hackathon Judge"
printf %s "demo1234" | aws amplifygen3 backend user create --env preview --email guard@tankerproof.demo --name "Ramesh Patil"
printf %s "demo1234" | aws amplifygen3 backend user create --env preview --email treasurer@tankerproof.demo --name "Meera Kulkarni"
aws amplifygen3 backend seed --env preview
```

### Live Environment Variables Checklist
Verify these variables are attached to the deployed environment:
- `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` *(injected automatically by Amplify Gen 3)*
- `BUCKET_NAME` and `BUCKET_REGION` *(injected by `integration connect s3`)*
- `BEDROCK_REGION` and `BEDROCK_MODEL_ID` *(injected by `integration connect bedrock --arn ...`)*
- `NEXT_PUBLIC_USE_MOCK=false`

### S3 Bucket CORS (Domain-Locked)
Apply this CORS rule to your private S3 bucket so only `https://tankerproof.amplify.app` can upload/read via 5-minute presigned URLs:
```json
[
  {
    "AllowedHeaders": ["Content-Type"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedOrigins": ["https://tankerproof.amplify.app"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 300
  }
]
```

### GitHub Actions Daily Health Check
`.github/workflows/health-check.yml` calls `GET ${HEALTHCHECK_URL}/api/health` once daily at **03:30 UTC (09:00 IST)** and fails if HTTP status is not `200`. Add repository variable `HEALTHCHECK_URL=https://tankerproof.amplify.app` in **GitHub Settings → Secrets and variables → Actions → Variables**.

---

## Estimated Monthly Costs (`ap-south-1`, Low–Moderate Society Traffic)

| Service | Usage Assumption | Est. Cost / Month |
| --- | --- | --- |
| **Amplify Gen 3 Hosting & Backend** | Basic plan (free tier hosting + small Postgres DB) | **\$0** (free Basic tier limits) |
| **Amazon S3 (Private)** | ~500 photos/mo (~250 MB compressed JPEGs) | **< \$0.05** |
| **Amazon Bedrock (Vision model)** | ~1,000 image reads/mo (2 photos/delivery) | **~\$0.20 – \$1.50** *(depends on model)* |
| **GitHub Actions** | 1 daily curl (~30 s/mo) | **\$0** (free tier) |
| **Total (pilot / single society)** | | **~\$0.25 – \$1.55 / mo** |

---

## License

Released under the [MIT License](LICENSE).
