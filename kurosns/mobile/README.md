# KURO SNS Mobile

This directory is an independently maintained mobile application. The PC application remains at `/kurosns/index.html` and is not imported or modified by this mobile entry point.

## Separation boundary

- Mobile UI, styles, and app metadata live in this directory.
- The existing Cloudflare API, authentication service, and database remain shared.
- The mobile page is a separately maintained snapshot of the existing feature-complete SNS UI; future mobile UI changes must be made here, not in the PC entry point.
- The PC page must not import files from this directory.

## Web preview

After this branch is merged and published:

- Mobile web: `https://kurolab.cc.cd/kurosns/mobile/`
- PC web: `https://kurolab.cc.cd/kurosns/`

## Capacitor

Install dependencies and build the local web bundle:

```sh
npm install
npm run build
npx cap add android
npx cap sync android
```

The initial Android shell opens the mobile web origin hosted on KURO Lab. This keeps the existing same-origin Cloudflare API and authentication flow working during the first app validation. It requires an internet connection; offline-first bundling and native OAuth/deep-link handling are follow-up work.

Build a debug APK:

```sh
cd android
./gradlew assembleDebug
```

The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

## Safety checks

- Do not change `../index.html` when implementing mobile-only UI.
- Keep the shared API contract backward-compatible with the PC client.
- Validate PC and mobile separately when shared API behavior changes.
