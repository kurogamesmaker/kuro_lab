# KURO SNS mobile test app

This directory contains the first Capacitor wrapper for KURO SNS.

## Current test architecture

- Android and iOS use the same Capacitor app ID: `cc.cd.kurosns`.
- The native shell loads the existing HTTPS KURO SNS site at `https://kurolab.cc.cd/kurosns/`.
- The existing Cloudflare API proxy, Supabase authentication, and media paths remain same-origin with the production site.
- Cleartext HTTP and mixed content are disabled.
- This first test shell requires an internet connection. It does not bundle the web application for offline use.

The remote-site approach is intentional for the first test build: it avoids changing the existing API CORS and authentication configuration before the native shell is validated. A later bundled-web build should first add and test explicit native-origin handling in the Cloudflare proxy.

## Android debug APK

Requirements: Node.js 22+, npm, Java 21, and Android SDK.

```sh
npm install
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

APK output:

`android/app/build/outputs/apk/debug/app-debug.apk`

Install it on a test Android device using Android's package installer. Android may ask the device owner to permit installation from the chosen file source. Only install builds from this repository's trusted build workflow.

## iPhone testing

Requirements: macOS, Xcode, and an Apple development signing identity for installation on a physical iPhone.

```sh
npm install
npx cap add ios
npx cap sync ios
npx cap open ios
```

Select the App target in Xcode, configure Signing & Capabilities with the responsible developer's Apple team, connect the test iPhone, and run the app. A physical-device IPA must be signed; an unsigned IPA is not installable on a normal iPhone.

## Security notes

- Do not put Supabase service-role keys, Cloudflare API tokens, or signing credentials in this directory.
- Use a separate test account for app validation.
- Keep the production site and backend as the authority for authentication and authorization.
- This wrapper is a test build, not an app-store release.
