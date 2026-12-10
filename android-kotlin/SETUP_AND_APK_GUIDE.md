# KMS Auto Traders — Google Sheets, Apps Script & Android APK Setup Guide

## 1. Free Cost & Quotas Breakdown (₹0/month)
- **Google Sheets**: Free with a standard Google account (`kmsautotraders@gmail.com`). Supports up to 10 million cells per spreadsheet.
- **Google Apps Script Web App**: Free (`₹0/month`).
  - Personal Gmail limit: **20,000 URL Fetch / Web App calls per day**, **6 minutes max per execution**, **30 simultaneous executions**.
  - For a retail/wholesale spare parts shop, 20,000 requests/day is far more than enough at zero monthly cost.
- **Android Studio & APK**: Free to compile and sideload directly onto your Android phones (`₹0`). Only publishing to Google Play Store requires a one-time $25 Google Play Developer fee (optional — not needed if you install the APK directly on shop/mechanic phones).

---

## 2. Safe Google Apps Script Upgrade (v4.1) — Existing Sheet (445 Products)
> **CRITICAL:** If your spreadsheet already contains your 445 products, **DO NOT** run `setupSheets` or clear/reset the sheet! Upgrading `Code.gs` only replaces script logic and preserves every existing row, price, stock quantity, and image URL.

1. Open your existing **KMS AUTO TRADERS DB** Google Sheet (`kmsautotraders@gmail.com`).
2. Click **Extensions -> Apps Script**.
3. Replace the contents of `Code.gs` with the complete `/google-apps-script/Code.gs` (**v4.1**) file and click **Save** (`Ctrl+S`).
4. Click **Deploy -> Manage deployments -> Edit (pencil icon) -> Version: New version -> Deploy**.
   - Keeping **Manage deployments -> Edit** preserves your existing `/exec` deployment URL:
     `https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec`
5. Verify `?page=api&action=health` returns `"version":"4.1"`.

*(Only for a brand-new empty spreadsheet: run `setupSheets` once after pasting `Code.gs`, then Deploy -> New deployment -> Web app -> Execute as Me -> Access: Anyone.)*

---

## 3. Connect the Android Kotlin App (v4.1.0)
1. Install **Android Studio** (Ladybug or newer) on Windows/Mac/Linux.
2. Open the `/android-kotlin` folder as an existing project in Android Studio.
3. Optional: In `/android-kotlin/local.properties`, you may explicitly override `APPS_SCRIPT_URL` and optional `WEB_APP_BASE_URL` (for resolving relative `/uploads/...` images from your web server):
   ```properties
   APPS_SCRIPT_URL=https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec
   ```
   *(If omitted, `app/build.gradle.kts` defaults to the verified live v4.1 `/exec` deployment URL above.)*
4. Let Gradle sync finish.

---

## 4. Build & Install the APK on Your Android Phone
### Method A: Direct APK Transfer (No cables needed)
1. In Android Studio, click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
2. Click **locate** in the notification popup to find `app-debug.apk` (inside `app/build/outputs/apk/debug/`).
3. Send `app-debug.apk` to your Android phone (via Google Drive, WhatsApp Document, or USB).
4. Tap `app-debug.apk` on your phone -> Allow **"Install unknown apps"** when prompted -> Tap **Install**.

### Method B: USB Cable (ADB)
1. On your Android phone, open **Settings -> About phone -> tap Build number 7 times** to enable Developer Options.
2. Enable **USB Debugging** in Developer Options and plug into your PC.
3. Click the green **Run** (`▶`) button in Android Studio.

### First Login Security Flow
1. Open **KMS AUTO TRADERS** on your phone.
2. Tap **OWNER LOGIN** -> You will see the one-time **Owner First-Time Setup** screen.
3. Create your Owner username & password (stored as a salted SHA-256 hash inside the private `USERS` sheet).
4. From the Owner Console -> **Users** tab, create individual login accounts for your mechanics.
