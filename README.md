# Housekeeping Points

Personal hotel housekeeping tracker for recording daily rooms cleaned, calculating JPY earnings with half-room precision, reviewing work history, verifying monthly payslips, receiving native Android shift reminders, and reading workplace worksheets with OpenRouter AI.

## Architecture

- **Backend (`server.js`, `src/`)**: CommonJS Express server with atomic JSON file persistence (`data/housekeeping.json`), serialized write queue, strict schema validation, and server-side OpenRouter proxy (`/api/photo/analyze`).
- **Shared Frontend & Logic (`public/`)**: Responsive, mobile-first HTML5 / CSS3 / Vanilla JS single-page application with zero external runtime dependencies. `public/js/calculations.js` and `public/js/shifts.js` are shared across the web frontend, Android WebView, backend validation, and automated tests.
- **Storage Adapter (`public/js/storage.js`)**: Automatically detects Web vs Android WebView via `window.HousekeepingNative.getPlatformInfo()`. Web mode uses the Express REST API; Android mode uses `localStorage` and native `SharedPreferences` + `AlarmManager` offline.
- **Android App (`android/`)**: Native Kotlin WebView wrapper (`WebViewAssetLoader`), Storage Access Framework photo picker, `OpenRouterClient`, `ShiftScheduler` (`AlarmManager`), `ShiftAlarmReceiver`, and `BootReceiver`. The Gradle `syncSharedFrontendAssets` task automatically packages `public/` into `android/app/src/main/assets/www/` before every build.

## Running the Web Server

1. Copy `.env.example` to `.env` and optionally set `OPENROUTER_API_KEY`:
   ```sh
   cp .env.example .env
   ```
2. Install dependencies and start the server:
   ```sh
   npm install
   npm start
   ```
   The server binds `HOST=0.0.0.0` and `PORT=3100` (accessible from other devices on the same Wi-Fi network at `http://<your-computer-ip>:3100`).
   For AI Studio preview mode on port 3000, run `npm run dev`.

## Verification Commands

- Run tests: `npm test`
- Syntax check: `npm run lint`
- Build & sync Android assets: `npm run build`

## Building the Android APK

Open `android/` in Android Studio or run `./gradlew assembleDebug` inside `android/` (requires Android SDK 34 and JDK 17). The build automatically copies `public/` into the APK assets.
