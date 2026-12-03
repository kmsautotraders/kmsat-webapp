# KMS Auto Traders — Google Sheets, Apps Script & Android APK Setup Guide

## 1. Free Cost & Quotas Breakdown (₹0/month)
- **Google Sheets**: Free with a standard Google account (`kmsautotraders@gmail.com`). Supports up to 10 million cells per spreadsheet.
- **Google Apps Script Web App**: Free (`₹0/month`).
  - Personal Gmail limit: **20,000 URL Fetch / Web App calls per day**, **6 minutes max per execution**, **30 simultaneous executions**.
  - For a retail/wholesale spare parts shop, 20,000 requests/day is far more than enough at zero monthly cost.
- **Android Studio & APK**: Free to compile and sideload directly onto your Android phones (`₹0`). Only publishing to Google Play Store requires a one-time $25 Google Play Developer fee (optional — not needed if you install the APK directly on shop/mechanic phones).

---

## 2. Step-by-Step Google Sheets & Apps Script Setup
1. Open [Google Sheets](https://sheets.google.com) signed in as your business Google account (`kmsautotraders@gmail.com`) and create a blank spreadsheet named **KMS AUTO TRADERS DB**.
2. Keep the spreadsheet **Private** (do NOT set Share to "Anyone with the link can edit").
3. Click **Extensions -> Apps Script**.
4. Delete any starter code in `Code.gs` and paste the complete `/google-apps-script/Code.gs` file from this repository.
5. Click **Save** (`Ctrl+S`), then select `setupSheets` from the function dropdown at the top and click **Run**.
   - Approve the one-time authorization prompt ("Advanced -> Go to KMS Auto Traders -> Allow").
   - Verify your spreadsheet now has all 7 formatted tabs: `PRODUCTS`, `USERS`, `PURCHASES`, `SALES`, `SALE_ITEMS`, `STOCK_MOVEMENTS`, `SETTINGS`.
6. Click **Deploy -> New deployment**:
   - Type: **Web app**
   - Execute as: **Me** (`kmsautotraders@gmail.com`)
   - Who has access: **Anyone**
   - Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

---

## 3. Connect the Android Kotlin App
1. Install **Android Studio** (Ladybug or newer) on Windows/Mac/Linux.
2. Open the `/android-kotlin` folder as an existing project in Android Studio.
3. In `/android-kotlin/local.properties`, add your deployed Web App URL:
   ```properties
   APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
   ```
   *(Never store Google Sheet IDs, API keys, or passwords inside the Android code.)*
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
