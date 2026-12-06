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

Organizers can edit trip details, choose an automatic or built-in cover, and confirm archive or deletion from Trip Overview. The server enforces the same constraints as the web app. Trip members can filter the itinerary by day and load more activities. Organizers can create, edit, and remove activities. Saves open the saved date and activity creation reuses its submission key on retry. Members can suggest ideas and vote. Organizers can schedule ideas into the itinerary from a prefilled editor. Members can view the shared checklist or My Tasks. Organizers can assign tasks and link activities, and assignees or organizers can complete tasks with optional notes. Members can browse, filter, and manage their private expenses. They can link an entry to an itinerary activity, and saves open the exact expense. Group Expenses shares a separate ledger with active members and defaults the payer to the signed-in user. Expense History lists personal ledgers across trips. Both ledgers can download the server-generated PDF and open Android’s share sheet. A new development APK is required after adding the native file-sharing dependencies. Active members can pick and upload photos in batches, view the shared album, and delete photos according to their role. The native photo picker requires a rebuilt APK. Mobile features still pending include cover uploads, email-link sign-in, and the remaining trip modules.

## Android invite links

Trip People lists active members and their roles. Organizers can create, share, email, replace, or revoke the invite from People. Email delivery uses the same server-side Resend configuration and invite as the web app. The form confirms provider acceptance and reuses the request key on retry. Travelers who confirm leaving return to Expense History, where their personal ledgers and reports remain available.

Organizers can share the active invite from Trip Overview using the Android share sheet. The share sheet uses the exact invite URL returned by the API for the current deployment. The Android invite screen supports Google sign-in in place, explicit joining, and direct Overview access for existing members.

For a distributed Android build, set `TRIPNEST_ANDROID_APP_LINK_HOST` to the public hostname in the deployment’s invite URLs, such as `tripnest-a.vercel.app`. This build handles only HTTPS `/join/` URLs on that host. Leave the variable empty for builds without a public association. Set `TRIPNEST_ANDROID_APP_LINK_SHA256` on the web deployment to the SHA-256 fingerprint of the Android certificate that signs the distributed build. Use a comma-separated value only when the site should verify more than one signed build. Redeploy the web app, regenerate the Android native project with Expo Prebuild, and rebuild the APK. The verification file is served at `/.well-known/assetlinks.json`. The existing web invite opens when Android has no verified app association. Local development can test route handling with `tripnest://join/<token>`.

[Expo Android App Links](https://docs.expo.dev/linking/android-app-links/)

## Android email sign-in

The sign-in and invitation screens can request a Firebase email link. Open it on Android and confirm the address used to request it. A trip invitation resumes after sign-in and still requires the traveler to confirm joining. If the app cannot open the link, Firebase uses the existing Tripnest browser sign-in page.

Enable Firebase Email Link sign-in and authorize the public Tripnest web domain. The default browser fallback uses the HTTPS `EXPO_PUBLIC_API_ORIGIN`. For a local API, set `EXPO_PUBLIC_EMAIL_LINK_ORIGIN` to an authorized HTTPS Tripnest web deployment that shares the same Firebase project and trip data. Deploy the native continuation API to the backend used by the app.

Register the SHA-1 and SHA-256 of the Android signing certificate in Firebase for `com.tripnest.app`. The Expo config registers `/__/auth/links` on the project's default Firebase Hosting domain separately from the Tripnest invite host. Run Expo Prebuild and rebuild the APK after changing these settings. Verify that Android opens the Firebase Hosting link in Tripnest with the signing certificate used by the installed build.

[Firebase Android email link setup](https://firebase.google.com/docs/auth/android/email-link-auth)

## iOS setup

Run `npm run ios` from `apps/mobile` with Xcode, CocoaPods, and an iOS Simulator installed. Use a reachable `EXPO_PUBLIC_API_ORIGIN`, such as `https://tripnest.site`. The Android emulator address `10.0.2.2` is specific to Android.

- Register the iOS bundle ID `com.tripnest.app` in the existing Firebase project. Set `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` in `apps/mobile/.env.local` to the iOS OAuth client ID. Keep `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` for the shared Firebase credential flow. Expo adds the reversed iOS client ID as a callback URL scheme at prebuild.
- For signed device builds, enable Associated Domains for the App ID in the Apple Developer team and enter the same Team ID in Firebase's iOS app settings. Confirm the Firebase Hosting domain serves `/.well-known/apple-app-site-association` for `/__/auth/links`.
- Set `TRIPNEST_IOS_UNIVERSAL_LINK_HOST=tripnest.site` when building for the production invitation domain. Set `TRIPNEST_IOS_APPLE_TEAM_ID` in the web deployment and redeploy so `/.well-known/apple-app-site-association` advertises `/join/*`.
- Regenerate the iOS native project and rebuild after changing OAuth or Associated Domains configuration. Verify Google sign-in, email sign-in, and HTTPS invitations on a signed iPhone build.
