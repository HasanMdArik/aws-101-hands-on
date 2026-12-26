# CUET Past Question Analyzer — AWS 101 Hands-On

An end-to-end, serverless **Intelligent Document Processing (IDP)** web application built with **TypeScript, Next.js, and AWS**. Upload a CUET past question paper (PDF, PNG, or JPEG) to extract its text with **Amazon Textract**, analyze exam trends and predict likely questions with **Amazon Bedrock**, and inspect live cloud telemetry and logs — all running on AWS in `ap-southeast-1` (Singapore).

---

## What This App Does

1. **Direct, Secure Uploads:** Requests a short-lived presigned URL from AWS Lambda and uploads your question paper straight from the browser to a **private, versioned Amazon S3 bucket** (no AWS credentials in the browser, and bypasses Lambda's 6 MB payload limit so you can upload files up to **10 MB**).
2. **Serverless OCR (`Amazon Textract`):** Automatically detects whether your file is a single-page image/PDF (fast synchronous `DetectDocumentText`) or a multi-page PDF (automatic asynchronous `StartDocumentTextDetection` + polling).
3. **AI Exam Analysis (`Amazon Bedrock`):** Uses **Amazon Nova Lite** (`apac.amazon.nova-lite-v1:0`) via the Converse API with forced **Tool Calling** to return structured JSON:
   - Detected course/subject (`subjectGuess`)
   - High-frequency **topic weightage**
   - **Key concepts** to revise
   - **Predicted exam questions** (steerable with custom focus instructions like *Top Repeated Topics*, *5 Viva Questions*, or *Key Formulas & Derivations*)
4. **Archiving & Observability:** Archives every analysis report to S3 under `results/`, shows live stage latencies and token usage in the UI's **AWS Pipeline Telemetry & Extracted OCR Text** drawer, and logs structured JSON events to **Amazon CloudWatch Logs**.

---

## What You'll Learn

- **Amazon S3:** Private buckets, Object Versioning, CORS for browser uploads, and Presigned `PUT` URLs.
- **AWS Lambda (Node.js 22.x):** Serverless TypeScript APIs, Function URLs, timeouts/memory sizing, and Reserved Concurrency as a cost guardrail.
- **AWS IAM:** Writing a least-privilege execution policy (no wildcard admin access) including APAC cross-region Bedrock inference ARNs.
- **Amazon Textract:** Reading documents directly from S3 with automatic sync/async OCR handling.
- **Amazon Bedrock:** Using the Converse API, prompt-injection delimiting, and Tool Calling for guaranteed structured JSON output.
- **AWS Amplify Hosting:** Deploying a Next.js static export (`output: 'export'`) directly from GitHub with automated CI/CD (`amplify.yml`).
- **Amazon CloudWatch Logs:** Tracing end-to-end requests with structured JSON logs and `requestId` correlation.

---

## Architecture

```text
Browser (Next.js Static Export on AWS Amplify Hosting)
  │
  ├── 1. POST /presign ─────────► AWS Lambda (Node.js 22.x + Function URL)
  │      ◄── 300s Presigned PUT      └─ Signs PutObject URL for uploads/<timestamp>-<file>
  │
  ├── 2. PUT <presigned-url> ───► Amazon S3 (cuet-past-papers-<id>, Private + Versioning + CORS)
  │                                  └─ Direct browser-to-S3 upload (up to 10 MB)
  │
  └── 3. POST /analyze ─────────► AWS Lambda (512 MB, 60s timeout)
                                     ├─ Validates object via HeadObject (uploads/, MIME, <= 10 MB)
                                     ├─ Stage 1: Amazon Textract (sync image/1-page or async multi-page PDF)
                                     ├─ Stage 2: Amazon Bedrock Converse API (apac.amazon.nova-lite-v1:0)
                                     ├─ Archives JSON report to S3 under results/<timestamp>-<file>.json
                                     └─ Emits structured JSON logs to Amazon CloudWatch Logs
```

---

## Repository Structure

```text
aws-101-hands-on/
├── amplify.yml                    # AWS Amplify Hosting build config (monorepo appRoot: frontend)
├── package.json                   # Root pnpm workspace scripts
├── pnpm-workspace.yaml            # Workspace definition (shared, backend, frontend)
├── shared/
│   └── types.ts                   # Shared TypeScript API contracts & telemetry types (@cuet/shared)
├── backend/
│   ├── src/
│   │   ├── index.ts               # Lambda Function URL router (/health, /presign, /analyze)
│   │   ├── s3.ts                  # Presigned URL generator, HeadObject validator & result archiver
│   │   ├── textract.ts            # S3-native OCR (sync + async multi-page PDF polling)
│   │   └── bedrock.ts             # Bedrock Converse API + forced Tool Calling analyzer
│   ├── dist/
│   │   └── lambda-bundle.zip      # Pre-built Lambda deployment package ready to upload to AWS
│   ├── iam_policy.json            # Least-privilege IAM inline policy for the Lambda role
│   ├── s3_cors.json               # S3 CORS config for direct browser PUT uploads
│   └── test_event.json            # Sample GET /health test event for the AWS Lambda Console
└── frontend/
    ├── next.config.ts             # Next.js 15 static export configuration
    └── src/
        ├── app/                   # App Router pages & layout
        ├── components/            # EndpointConfig, FileUploader, PipelineStepper, ResultsView
        └── lib/                   # API client & endpoint settings loader
└── samples/
    ├── Chem-141_Question_Bank.pdf # Ready-to-use 15-page sample PDF for testing the app
    └── README.md                  # Sample details & OCR testing tips
```

---

## Step-by-Step Deployment Guide (Build It Yourself on AWS)

You can deploy the entire stack yourself in about **20–30 minutes** using only the AWS Console — no local build required because `backend/dist/lambda-bundle.zip` is already pre-built in this repository.

> **Region:** Use **`Asia Pacific (Singapore) ap-southeast-1`** for every step below so all services stay in the same region and match `backend/iam_policy.json`.

### Prerequisites

- An **AWS account** with permissions to create S3 buckets, Lambda functions, IAM inline policies, and Amplify apps, plus access to Amazon Textract and Amazon Bedrock in `ap-southeast-1`.
- A **GitHub account** (fork this repository so you can connect your fork to AWS Amplify Hosting).
- A question paper to test with — you can use the included [`samples/Chem-141_Question_Bank.pdf`](samples/Chem-141_Question_Bank.pdf) (see [`samples/README.md`](samples/README.md)) or any clean English PDF, PNG, or JPEG (`<= 10 MB`).

---

### Step 1 — Create a Private, Versioned Amazon S3 Bucket

1. Open **Amazon S3** in the AWS Console (`ap-southeast-1`) and click **Create bucket**.
2. Configure:
   - **Bucket name:** `cuet-past-papers-<your-unique-id>` (e.g., `cuet-past-papers-cuet2026-alice`)
     - *Important:* Keep the `cuet-past-papers-` prefix so it matches `backend/iam_policy.json` automatically.
   - **Block Public Access:** Keep **Block *all* public access** checked (**ON**).
   - **Bucket Versioning:** Select **Enable**.
   - **Default encryption:** Keep **SSE-S3** (default).
3. Click **Create bucket**.
4. Open your new bucket → **Permissions** tab → scroll to **Cross-origin resource sharing (CORS)** → click **Edit**.
5. Paste the contents of [`backend/s3_cors.json`](backend/s3_cors.json) and click **Save changes**.

> **Why keep the bucket private?** The browser never needs public write access. Lambda signs a temporary 300-second `PutObject` URL locked to a single file path (`uploads/<timestamp>-<filename>`) and content type.

---

### Step 2 — Create & Configure the AWS Lambda Function

1. Open **AWS Lambda** (`ap-southeast-1`) → click **Create function**.
2. Select **Author from scratch**:
   - **Function name:** `cuet-question-analyzer`
   - **Runtime:** **`Node.js 22.x`**
   - **Architecture:** `x86_64`
   - **Execution role:** Keep **Create a new role with basic Lambda permissions**.
3. Click **Create function**.
4. **Upload the backend bundle:**
   - On the **Code** tab, click **Upload from** → **`.zip file`**.
   - Upload [`backend/dist/lambda-bundle.zip`](backend/dist/lambda-bundle.zip) and click **Save**.
   - Under **Runtime settings**, confirm **Handler** is `index.handler`.
5. **Increase timeout and memory:**
   - Go to **Configuration** → **General configuration** → **Edit**:
     - **Memory:** `512 MB`
     - **Timeout:** `1 min 0 sec` (`60` seconds) — *required because multi-page PDF OCR + Bedrock inference takes ~5–20 seconds; the default 3 seconds will time out.*
   - Click **Save**.
6. *(Optional cost guardrail)* Go to **Configuration** → **Concurrency** → **Edit** → **Reserve concurrency** = `5` → **Save**. *(Note: AWS requires leaving at least 100 unreserved concurrency units; brand-new AWS accounts with a starter quota of 10 can skip this step.)*
7. **Add environment variables:**
   - Go to **Configuration** → **Environment variables** → **Edit** and add:

   | Key | Value | Required | Notes |
   | :--- | :--- | :---: | :--- |
   | `BUCKET_NAME` | `cuet-past-papers-<your-unique-id>` | Yes | Exact S3 bucket name from Step 1 |
   | `MODEL_ID` | `apac.amazon.nova-lite-v1:0` | Recommended | APAC cross-region inference profile for Amazon Nova Lite |
   | `DEMO_ACCESS_KEY` | *(any secret string)* | Optional | When set, `/presign` and `/analyze` require a matching `x-demo-key` header |

   - Click **Save**. *(Do not set `AWS_REGION` — Lambda provides it automatically.)*

---

### Step 3 — Attach Least-Privilege IAM Permissions

1. In your Lambda function, go to **Configuration** → **Permissions** and click the **Role name** link under **Execution role** (opens IAM).
2. Under **Permissions policies**, click **Add permissions** → **Create inline policy**.
3. Switch to the **JSON** tab and paste the exact contents of [`backend/iam_policy.json`](backend/iam_policy.json).
4. Click **Next**, name the policy `CuetIdpLeastPrivilegePolicy`, and click **Create policy**.

> **Why does Bedrock need two ARNs?** `apac.amazon.nova-lite-v1:0` is an APAC cross-region inference profile. IAM requires permission on both the `ap-southeast-1` inference profile ARN and the wildcard-region (`*`) foundation model ARN so Bedrock can route inference across APAC regions.

---

### Step 4 — Smoke-Test & Enable Lambda Function URL

1. Back in the Lambda Console, open the **Test** tab → **Create new event**:
   - **Event name:** `HealthCheckEvent`
   - Paste [`backend/test_event.json`](backend/test_event.json) → **Save** → **Test**.
   - Confirm `"statusCode": 200` and `"bucketConfigured": true` in the response body.
2. Go to **Configuration** → **Function URL** → **Create function URL**:
   - **Auth type:** `NONE`
   - Check **Configure cross-origin resource sharing (CORS)**:
     - **Allow origin:** `*`
     - **Allow headers:** `content-type`, `x-demo-key`
     - **Allow methods:** `GET`, `POST`
   - Click **Save**.
3. **Copy your Function URL** (e.g. `https://<id>.lambda-url.ap-southeast-1.on.aws/`).
4. Open `<your-function-url>/health` in your browser to confirm you get a live JSON health response!

> **Good to know:** `backend/src/index.ts` intentionally never adds `Access-Control-Allow-Origin` headers in code because Lambda Function URL injects them automatically. Adding CORS headers in both places causes duplicate headers (`*, *`) that browsers reject.

---

### Step 5 — Deploy the Frontend on AWS Amplify Hosting

1. **Fork** this repository to your own GitHub account.
2. Open **AWS Amplify** (`ap-southeast-1`) → click **Create new app** (or **Deploy an app**).
3. Choose **GitHub**, authorize AWS Amplify, and select your forked repository and `main` branch.
4. Confirm Amplify detects the root [`amplify.yml`](amplify.yml) (`appRoot: frontend`, `baseDirectory: out`).
5. Expand **Advanced settings** → **Environment variables** and add:
   - **`NEXT_PUBLIC_LAMBDA_URL`** = `<your copied Lambda Function URL>`
   - *(Leave `NEXT_PUBLIC_DEMO_ACCESS_KEY` unset if you want to enter your `DEMO_ACCESS_KEY` manually via the in-app **Connection** panel instead of embedding it in client JS.)*
6. Click **Save and deploy**. Wait ~2–4 minutes for **Provision → Build → Deploy** to turn green, then click **Visit deployed URL**.

---

### Step 6 — Test the App & Explore Cloud Observability

1. On your live Amplify site, verify the header badge shows green **`Connected`** (`ap-southeast-1`).
   - *Tip:* Click **Connection** in the top-right header anytime to inspect the endpoint, enter a `Demo access key`, or override the Lambda URL locally. You can also pass `?api=<your-lambda-url>` in the browser URL.
2. Upload a **PDF, PNG, or JPEG** (`<= 10 MB`), optionally pick a **Focus instructions** preset, and click **Analyze paper**.
3. Watch the 4-step **AWS pipeline** stepper run live (`Presign` → `S3 Upload` → `Textract OCR` → `Bedrock Analysis`).
4. Expand **`AWS Pipeline Telemetry & Extracted OCR Text`** at the bottom of the results to inspect:
   - `Request ID`, `Textract mode` (`sync` vs `async`), `Page count`, `OCR confidence`, token usage, and per-stage latencies (`ms`).
   - The raw text extracted by Amazon Textract.
5. **Inspect AWS resources in the Console:**
   - **Amazon S3:** Check `uploads/` (your paper) and `results/` (archived JSON report), and toggle **Show versions** ON to see S3 Version IDs.
   - **Amazon CloudWatch Logs:** Open Lambda → **Monitor** → **View CloudWatch logs** and search for the `Request ID` shown in the UI to trace `request_start`, `s3_validated`, `textract_complete`, `bedrock_complete`, `s3_archived`, and `request_complete`.

---

## Local Development (Optional)

Want to modify the UI or backend code and rebuild?

### Requirements

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0` (`corepack enable` activates the pinned pnpm version automatically)

### Commands

```bash
# 1. Install all workspace dependencies (shared, backend, frontend)
pnpm install

# 2. Run the Next.js frontend locally (http://localhost:3000)
pnpm run dev:frontend
```

To connect your local frontend to your deployed Lambda Function URL, choose any of these three options:
1. Copy [`frontend/.env.example`](frontend/.env.example) to `frontend/.env.local` and set `NEXT_PUBLIC_LAMBDA_URL`
2. Open `http://localhost:3000/?api=https://<your-id>.lambda-url.ap-southeast-1.on.aws`
3. Click **Connection** in the header and paste your Function URL (saved in `localStorage`).

```bash
# Type-check all workspaces
pnpm run typecheck

# Rebuild backend/dist/lambda-bundle.zip after editing backend/src/*
pnpm run build:backend

# Build the static frontend export (outputs to frontend/out/)
pnpm run build:frontend

# Build everything
pnpm run build
```

After rebuilding `backend/dist/lambda-bundle.zip`, re-upload the `.zip` file on your Lambda function's **Code** tab.

---

## API Reference

Your Lambda Function URL exposes three routes:

| Method & Route | Description | Auth (`x-demo-key`) |
| :--- | :--- | :---: |
| `GET /health` | Returns region, configured `modelId`, S3 bucket status, and whether `DEMO_ACCESS_KEY` is enabled. | Always public |
| `POST /presign` | Validates filename, MIME type (`application/pdf`, `image/png`, `image/jpeg`), and size (`<= 10 MB`), and returns a 300s presigned S3 `PUT` URL. | Required if `DEMO_ACCESS_KEY` is set |
| `POST /analyze` | Verifies the uploaded S3 object via `HeadObject`, extracts text with Textract, runs Bedrock Nova Lite analysis, archives JSON to `results/`, and returns results + telemetry. | Required if `DEMO_ACCESS_KEY` is set |

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| **`502` or timeout after 3s on `/analyze`** | Lambda timeout is still at the 3-second default. | Set Lambda **Timeout** to **`60s`** and **Memory** to **`512 MB`** under **Configuration → General configuration**. |
| **Step 02 fails (S3 upload error)** | S3 bucket CORS is missing `PUT` or `*` headers. | Paste [`backend/s3_cors.json`](backend/s3_cors.json) into S3 → **Permissions → CORS**. |
| **Header shows `Endpoint unreachable` / CORS error** | Function URL CORS wasn't enabled or is missing headers. | Under Lambda → **Configuration → Function URL → Edit**, enable CORS with `Allow-Origin: *`, `Allow-Methods: GET, POST`, `Allow-Headers: content-type, x-demo-key`. |
| **`403 AccessDenied` on S3** | Bucket name does not start with `cuet-past-papers-`. | Rename/recreate bucket with `cuet-past-papers-` prefix, or update the S3 `Resource` ARN in your IAM inline policy. |
| **`403 AccessDenied` on Bedrock (Step 04)** | Missing either Bedrock ARN in IAM policy. | Ensure `bedrock:InvokeModel` includes **both** ARNs from [`backend/iam_policy.json`](backend/iam_policy.json). |
| **`401 Unauthorized` on `/presign` or `/analyze`** | `DEMO_ACCESS_KEY` is set on Lambda. | Open **Connection** in the UI header and enter the matching key, or unset `DEMO_ACCESS_KEY` in Lambda. |
| **`422` unreadable text error** | Password-protected, blank, or low-quality/handwritten scan. | Try a clean, printed English PDF or 150–300 DPI image under 5 MB. |

---

## Cleanup (Avoid Unexpected AWS Charges)

When you're finished experimenting, delete your resources in **`ap-southeast-1`** in this order:

1. **AWS Amplify:** Open your app → **App settings → General settings → Delete app**.
2. **AWS Lambda:** Select `cuet-question-analyzer` → **Actions → Delete** *(also removes the Function URL)*.
3. **AWS IAM:** Go to **Roles** → search `cuet-question-analyzer-role-` → **Delete**.
4. **Amazon S3:**
   - Select your `cuet-past-papers-<id>` bucket → click **Empty** → type `permanently delete` *(required to remove all object versions when Versioning is enabled)*.
   - Return to **Buckets** → select the bucket → click **Delete**.
5. **Amazon CloudWatch:** Go to **Logs → Log groups** → delete `/aws/lambda/cuet-question-analyzer`.
