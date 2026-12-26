# Sample Past Question Paper (`samples/`)

This folder includes a ready-to-use sample question paper so you can test the **CUET Past Question Analyzer** right after deploying your AWS stack.

---

## Included Sample

| File | Format / MIME Type | Pages | Size | Textract Mode |
| :--- | :--- | :---: | :---: | :--- |
| [`Chem-141_Question_Bank.pdf`](Chem-141_Question_Bank.pdf) | PDF (`application/pdf`) | 15 | ~4.95 MB | **Async** (`StartDocumentTextDetection` + polling) |

Because `Chem-141_Question_Bank.pdf` is a **multi-page PDF**, uploading it exercises the full asynchronous Amazon Textract pipeline (`textractMode: async`) along with direct-to-S3 presigned uploads and Amazon Bedrock structured exam analysis.

---

## How to Test It

1. Open your deployed **CUET Past Question Analyzer** web app (and confirm the top-right badge shows green **`Connected`**).
2. Drag and drop `samples/Chem-141_Question_Bank.pdf` into the **`Question paper`** upload box (or click to browse).
3. *(Optional)* Select one of the **Focus instructions** presets — for example:
   - **Top Repeated Topics**
   - **5 Viva Questions**
   - **Key Formulas & Derivations**
4. Click **`Analyze paper`** and watch the 4-step **AWS pipeline** progress:
   1. `01` Requesting S3 presigned URL (`POST /presign`)
   2. `02` Uploading directly to Amazon S3 (`PUT` to your private bucket)
   3. `03` Extracting text with Amazon Textract (async polling across all 15 pages)
   4. `04` Analyzing exam trends with Amazon Bedrock (`apac.amazon.nova-lite-v1:0`)

### What to Check in the Results

- **Exam analysis report:** Course/subject detection, topic weightage breakdown, key concepts, and predicted exam questions.
- **S3 keys:** Your uploaded file under `uploads/<timestamp>-Chem-141_Question_Bank.pdf` and the archived JSON report under `results/<timestamp>-Chem-141_Question_Bank.pdf.json`.
- **Telemetry & OCR drawer:** Expand **`AWS Pipeline Telemetry & Extracted OCR Text`** to inspect:
  - `Textract mode`: `async`
  - `Page count`: `15`
  - `OCR confidence`, input/output tokens, and stage latencies (`ms`)
  - Extracted text split by page markers (`--- Page 1 ---`, `--- Page 2 ---`, ...)

> **Note on timing:** Because this sample has 15 scanned pages, Textract async extraction may take roughly 15–35 seconds depending on AWS load. Make sure your Lambda timeout is set to **60 seconds** (not the 3-second default).

---

## Testing With Your Own Question Papers

You can also upload any of your own past papers or class tests! Keep these limits and tips in mind:

- **Supported formats:** PDF (`.pdf`), PNG (`.png`), and JPEG (`.jpg`, `.jpeg`).
- **Maximum file size:** **`10 MB`** (enforced on both the frontend and backend). Files under `5 MB` upload and process fastest.
- **Sync vs. Async Textract mode:**
  - Uploading a **single-page PNG, JPEG, or 1-page PDF** runs Textract in **`sync`** mode (`DetectDocumentText`, usually 1–3 seconds).
  - Uploading a **multi-page PDF (2+ pages)** automatically switches to **`async`** mode (`StartDocumentTextDetection` + polling).
- **Best OCR results:** Use clear, unencrypted English printed or cleanly scanned papers (150–300 DPI). Password-protected, blank, or heavily skewed/handwritten pages may fail OCR with a `422` error.
