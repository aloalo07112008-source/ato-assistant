# ATO Tax Assistant v2 (Local-First · Hardened · Antigravity)

A local Windows web application for organising Australian individual work-related tax records and preparing a personal myTax checklist (ATO financial year: 1 July – 30 June) using a **Local-First, AI-Last** architecture.

> **Legal Disclaimer:** Personal record-keeping and calculation helper only — **NOT tax advice**. You remain responsible for your own myTax lodgement; consult a Registered Tax Agent or the ATO for complex matters. This app **never** logs into or autofills myGov/myTax.

## Quick Start — Option A: Deploy Free Personal Web App on Vercel (Browser-Local Mode)

This project includes a zero-dependency **Browser-Local Engine** (`web/browser-engine.js`) plus `vercel.json` and `.vercelignore` for personal, non-commercial deployment on **Vercel Hobby (Free)**:

1. Push the repository source code to GitHub (never commit `profiles/`).
2. On [vercel.com/new](https://vercel.com/new), import your GitHub repository and click **Deploy** (Framework Preset: **Other**, Build Command: *empty*, Output Directory: *empty*).
3. When hosted statically on `*.vercel.app`, the app automatically activates **Browser-Local Mode**:
   - All records, files, ATO calculations, and exports run **100% inside your browser** (IndexedDB).
   - The Tier-3 Confidential Vault uses **Web Crypto PBKDF2-SHA256 (200,000 iterations) + AES-256-GCM + RFC 6238 TOTP** locally on your device — no personal tax data is ever sent to a server.
   - Use **Tab 5 → Create Backup Snapshot → Download (.json)** and **Import Backup (.json)** to back up or move data between devices.

## Quick Start — Option B: Local Windows Desktop Mode (Zero Dependencies)

- **Silent mode (no black terminal window):** Double-click `start-app-silent.vbs` (use `stop-app.bat` to stop).
- **Console mode (view server logs):** Double-click `start-app.bat`.
- Opens at `http://127.0.0.1:8787` and automatically uses the native C# + Windows DPAPI backend.
- Open this folder as your **Active Workspace in Antigravity** to activate `GEMINI.md` and the `ato-extract` low-token skill.

## Security Architecture (v2 Hardening)

- **Physical Isolation Outside Workspace:** All sensitive data (`passport`, `tfn_mygov`, `bank`, and raw unredacted originals) are stored in `%LOCALAPPDATA%\AtoTaxAssistantVault\<profile>\` — physically outside the Antigravity workspace so AI tools scanning the workspace cannot access them.
- **Dual-Layer Encryption:** Master Key derived in RAM via **PBKDF2 (200,000 iterations)** from a **≥ 12-character Master Passphrase** → **AES-256-CBC + HMAC-SHA256** → wrapped with **Windows DPAPI (`DataProtectionScope.CurrentUser`)** so copied files cannot be decrypted on another Windows account/PC.
- **Real RFC 6238 TOTP (2FA):** Generates a standard Base32 TOTP secret compatible with Google Authenticator / Authy / 1Password, plus 5 single-use hashed recovery codes.
- **No Unredacted TFN/BSB on Workspace Disk:** If an uploaded payslip/document contains TFN, BSB, bank account, or passport numbers, the app blocks storing it raw unless the External Vault is unlocked, encrypts the raw original into the External Vault, and stores **only a redacted copy** in the workspace.
- **Atomic Writes, Backups & Undo:** Atomic temp-file replacement prevents JSON corruption; snapshot backups (`.zip`), snapshot restore, and Undo Discard are built in.

## Australian ATO Tax Features (v2)

- **Dynamic Financial Years (`+ Year`):** Add any FY (e.g. `FY2026-27`, `FY2023-24`); each year starts `unverified` with an explicit ATO verification checklist.
- **ATO Depreciation Calculator:** Supports both **Diminishing Value (200%)** and **Prime Cost (100%)**, pro-rated by exact days held in the FY (leap-year aware), with a **multi-year depreciation schedule** and ATO **$300 set / identical item** checks.
- **D1 Car Expenses:** Supports both **Cents per km (5,000 km cap)** and **12-Week Logbook Method** with automatic comparison.
- **Smart GST Validation:** Supports `standard_gst`, `mixed_gst`, and `gst_free` receipts to eliminate false-alarm GST flags.
- **$300 Total Work-Related Substantiation Alert:** Warns whenever `D1 + D3 + D4 + D5 > $300 AUD`.
- **Multi-Year Substantiation Evidence Builder:** Structured **4-Week Representative Usage Diary** (phone/internet work %) and **12-Week Car Logbook** (valid up to 5 years), included in Level-1 exports.
- **Extended myTax Checklist:** Tracks non-receipt myTax sections (Bank Interest, Dividends & Franking Credits, Private Health Insurance / MLS, HELP/HECS, Personal Super Contributions D12 with Notice of Intent reminder).
- **Improved Local PDF Reader:** Built-in `FlateDecode` zlib decompression for text-layer PDFs at 0 tokens (scanned image-only PDFs route cleanly to Antigravity Skill or Gemini Flash).
