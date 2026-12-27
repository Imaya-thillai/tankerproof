# TankerProof: Proving Water Tanker Shortfalls with AWS Amplify Gen 3, PostgreSQL RLS, and Amazon Bedrock

**Category:** `#commercial-potential`  
**Live app:** https://tankerproof.amplify.app/  
**GitHub repository:** https://github.com/Imaya-thillai/tankerproof  
**Demo video:** `<PASTE_PUBLIC_YOUTUBE_LINK_HERE>`  
**License:** MIT

---

## Overview & The Problem It Solves

Across Indian cities, thousands of apartment associations buy drinking water by the tanker trip—paying flat rates for 8,000 L, 10,000 L, or 12,000 L loads. Yet when a tanker pulls up to the underground sump, the association has almost no trustworthy way to verify what actually landed in the tank.

If a 100-flat society orders **30 tankers per month** at **10,000 L billed** and deliveries average even **10% short**, **30,000 litres disappear every month**—over **360,000 litres a year** paid for and never received. Arguments between security guards, society treasurers, and tanker drivers go nowhere because nobody has timestamped, tamper-proof evidence.

**TankerProof** solves this with a simple three-step workflow:
1. **Before & after readings by the guard:** Confirm the pump is off, capture a photo of the sump dip pole, and enter the centimetre mark before unloading starts and after it finishes.
2. **Server-side math + AI verification:** The server computes exact litres received from tank geometry (`length × width × rise / 100 × 1000`), ignores any client-sent totals, flags loads short by **more than 5%**, and cross-checks both dip-pole photos using an image-capable **Amazon Bedrock** model in `ap-south-1`.
3. **Single-use vendor receipt:** For short deliveries, the treasurer shares a random 32-byte receipt link expiring in 14 days. The vendor reviews the photos and math and submits a one-time **Accept** or **Dispute** response with a note.

I built TankerProof as a full-stack **Next.js 16 (App Router)** app deployed on **AWS Amplify Gen 3** (`aws amplifygen3`), using **Amplify PostgreSQL** with Row-Level Security, **Better Auth**, a **private S3 bucket**, and **Amazon Bedrock**, all guided by the official **AWS Agent Toolkit `aws-amplify` (v3) skill**.

---

## My Biggest "Aha" Moment

My biggest surprise came from **PostgreSQL Row-Level Security (RLS) column grants combined with server-side auth cookies**.

Early on, it was tempting to think "RLS is on, so each society's delivery rows are isolated—done." Reading the Amplify Gen 3 `aws-amplify` v3 skill forced a sharper realization: **RLS hides other tenants' *rows*, not sensitive *columns* on rows the user is allowed to read.** If an authenticated member queried the `delivery` table through the Data API, they could read every granted column—including `token_hash`—even though the UI never displays it.

The clean fix was three layered defenses right inside the SQL migration:
- **Column-level grants** on `public.delivery` excluding `token_hash`, `token_expires_at`, and `token_used_at` from `authenticated`.
- **Non-recursive `private.*` security-definer helpers** (outside `public`, so PostgREST `/rest/rpc` never exposes them) to isolate societies cleanly and restrict `tank` / `vendor` writes to `treasurer`.
- **A database immutability trigger** (`private.check_delivery_integrity`) so once `before_at`, `after_at`, or `vendor_reply` is saved, even server code cannot silently overwrite a historical reading.

A second "aha" moment happened with **Bedrock cross-checks**: never overwrite the guard's typed reading with AI output. If Bedrock fails, times out, or disagrees by more than **2 cm**, TankerProof preserves the guard's exact entry and sets `status = 'needs_review'`. That makes the AI a trustworthy safety net instead of a silent single point of failure.

---

## A Tip & Community Resource That Helped

Installing the **Amplify Gen 3 skill in the AWS Agent Toolkit** saved hours of guesswork:

```bash
aws agent-toolkit update-skill --skill-name aws-amplify
```

Two practical tips for other builders using `aws amplifygen3`:
1. **Use `aws amplifygen3 local run` + `local db lint --level warning` early.** Running the full local stack in Docker caught schema and lint issues before deployment, and testing policies *through the Data API with real JWTs* (not `local db query`, which runs as `amplify_admin` and bypasses RLS) proved two-society isolation for real.
2. **Pass the incoming `Request` object directly to `createServerAuth` and decode `session_token` cookies when signing in on the server.** Deployed Amplify backends first emit stale empty `Max-Age=0` cookies and percent-encode values; selecting the non-empty `*amplifygen3.session_token` cookie and calling `decodeURIComponent` prevents mysterious "signed out on next page" bugs.

---

## What I Learned & What I Would Do Differently

- **What I learned:** Amplify Gen 3 (`amplify.jsonc` + SQL migrations + `integration connect s3` / `bedrock`) makes least-privilege cloud wiring dramatically cleaner than managing static access keys. Default `scoped` IAM mode limits server runtime permissions automatically to only connected resources.
- **What I would do differently:** First, I would check AWS CLI version (`>= 2.43.0`) and seed the live demo account (`judge@tankerproof.demo`) as part of the deployment checklist right after the first preview deploy. Second, I would pre-size and compress dip-pole photos on-device before uploading to S3 and store a calibrated ROI crop box so Bedrock reads worn painted scales even more reliably in low-light basements.

---

## What It Costs to Run (`ap-south-1`)

Designed for a typical single apartment society (~25–30 tanker deliveries/month, ~500 photos/month):

| Service | Usage Assumption | Est. Monthly Cost |
| --- | --- | --- |
| **AWS Amplify Gen 3 Hosting & PostgreSQL** | Basic plan (free tier) | **\$0.00** |
| **Amazon S3 (Private Bucket)** | ~500 compressed JPEGs (~250 MB) + presigned URLs | **< \$0.05** |
| **Amazon Bedrock (Image-capable model)** | ~1,000 image reads/month (`maxTokens: 256`) | **~\$0.20 – \$1.50** |
| **GitHub Actions Daily Health Check** | 1 daily call to `/api/health` (~30 s/mo) | **\$0.00** |
| **Total** | | **~\$0.25 – \$1.55 / month** |

Every component scales down near zero when idle, and a single prevented short load easily covers years of infrastructure cost.

---

## Links & Verification

- **Live App:** https://tankerproof.amplify.app/
- **GitHub Repo (MIT License):** https://github.com/Imaya-thillai/tankerproof
- **Demo Video (< 3 min):** `<PASTE_PUBLIC_YOUTUBE_LINK_HERE>`
- **Category:** `#commercial-potential`

Built for the **AWS Amplify your Ideas Competition** (`#AWSAmplifyCompetition`).
