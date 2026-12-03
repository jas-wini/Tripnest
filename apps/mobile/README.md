# Tripnest Mobile

Expo and React Native Android development app. It uses the existing Tripnest Firebase project and Next.js API. Both clients see the same trips when signed in to the same account.

## Configure Android Google sign-in

1. Register the Android application ID `com.tripnest.app` in the existing Firebase project. Add the SHA-1 fingerprint of the certificate that signs the Android build. The local setup uses a dedicated debug keystore in the ignored `.signing/` directory. After regenerating `android/` with Expo Prebuild, copy that keystore to `android/app/debug.keystore` before building. Use `./gradlew signingReport` from the generated `android` directory to check the fingerprint. Each developer can register the fingerprint for their own debug key.
2. Copy `.env.example` to `.env.local` in this directory. Copy the public Firebase web configuration from the Next.js app and set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` to the Google OAuth **Web application** client ID for the same Firebase project.
3. Point `EXPO_PUBLIC_API_ORIGIN` at an HTTPS deployment that includes native bearer-token support. For a local Android emulator development build, `http://10.0.2.2:3000` connects to the Next.js dev server on the host. A physical device needs a reachable HTTPS deployment.
4. With an Android emulator or device and the Android SDK available, run `npm ci` and `npm run android` from this directory. Use `npm start` for later Metro sessions. This app uses an Expo development build for native Google sign-in.

Only public Firebase client configuration belongs in the mobile app. Firebase Admin, MongoDB, invite encryption, and R2 credentials belong in the Next.js server environment.

## Implemented flow

Google sign-in → My Trips → Create Trip → Trip Overview. My Trips refreshes when reopened. The create form persists an idempotency key for safe retries. Trip Overview reads the same next activity and upcoming tasks as web. The screens use the mobile Stitch references for Sign In, My Trips, Plan a New Trip, and Trip Overview.

Organizers can edit trip details, choose an automatic or built-in cover, and confirm archive or deletion from Trip Overview. The server enforces the same constraints as the web app. Mobile cover uploads, email-link sign-in, invite app links, and the remaining trip modules are pending.
