# Releasing to the App Store and Google Play

The mobile apps are the same interface as the web app, packaged with Capacitor. They connect to a
scanner server that the user runs (see [DEPLOY.md](DEPLOY.md)); the server does the recognition.

**What is ready:** the iOS and Android projects (`frontend/ios`, `frontend/android`), icons, splash
screens, camera permissions, the connect and settings screens, privacy policy and listing text.

**What only you can do:** create the developer accounts, sign the builds, host the privacy policy,
provide a review server, and submit. None of that can be done from this repository.

**Verified:** the Android project compiles to a debug APK (package `app.holofolio.scanner`, camera
and internet permissions, web bundle included). The interface was checked in a phone-sized browser.

**Not yet verified:** neither app has been run on a device or simulator, so the in-app camera, the
permission prompts and the connection to a server from inside the app are untested. The iOS project
has never been built; that needs a Mac with Xcode. Release signing has not been done.

## Costs you need to approve

| Item | Cost | Notes |
| --- | --- | --- |
| Apple Developer Program | US$99 per year | Required to publish on the App Store |
| Google Play Console | US$25 once | Required to publish on Google Play |
| Review/demo server | Your choice | See "The review server" below |

This is the first recurring cost in the project. Everything else stays free.

## Decisions to make before submitting

1. **Name.** The app is called "Holofolio" as a placeholder. Check that the name is free in both
   stores and is not someone's trademark, then change it in `frontend/src/lib/server.ts`
   (`APP_NAME`), `frontend/capacitor.config.ts`, `frontend/vite.config.ts` and `frontend/index.html`.
2. **Bundle identifier.** `app.holofolio.scanner` in `frontend/capacitor.config.ts`. Use a domain you
   control. It cannot be changed after the first release. If you change it after the native
   projects exist, also change it in Xcode and in `frontend/android/app/build.gradle`.
3. **Who the app is for.** As built, each user needs their own server. That is a small audience.
   Reaching everyone would need a server you host for all users, with accounts, running costs and
   privacy obligations. The app supports a built-in server address (`VITE_DEFAULT_SERVER`), but the
   server has no user accounts yet. Decide this before investing in store listings.

## Intellectual property — read before submitting

This is the most likely reason for rejection or later removal. It is not legal advice.

- The app's name, icon and artwork are original. Keep it that way: no Pokémon logo, Poké Ball,
  character art or the words "Pokémon"/"Pokédex" in the **name or icon**.
- Describing compatibility is normal practice ("for Pokémon TCG cards") in the subtitle or
  description, with the disclaimer already shown in the app's Settings and connect screen.
- Card images are loaded from TCGdex at runtime; none are bundled. Use your own photos or mock
  cards in store screenshots, not official card art, to reduce the risk of a complaint.
- Apple guideline 5.2 and Google's impersonation and IP policies apply. The Pokémon Company can
  request removal of any unofficial app. A trademark lawyer can assess the risk; I cannot.
- Aggregated prices originate from TCGplayer and Cardmarket through TCGdex. That was acceptable for
  personal use. For a published app, check TCGdex's terms and consider asking them.

## The review server

Apple and Google reviewers must be able to use the app. An app that only shows a "connect to your
server" screen will be rejected. Provide a reachable HTTPS server and its token in the review notes:

- run the server on a small cloud machine or your Mac behind a public HTTPS address, with
  `API_TOKEN` set, for the duration of review; or
- ship with a hosted default server (decision 3).

A Tailscale-only address will not work for reviewers.

## Build the apps

```bash
cd frontend
npm ci
npm run icons                 # only after changing resources/icon.svg
npx capacitor-assets generate --iconBackgroundColor '#141127' --splashBackgroundColor '#141127' --ios --android
npm run sync                  # builds the native bundle and copies it into both projects
```

### Android

1. Install Android Studio. Open `frontend/android`.
2. Run on a phone or emulator. Check: connect screen, live camera scan, photo scan, collection.
3. Create an upload key: Build → Generate Signed App Bundle. Keep the keystore and its passwords
   somewhere safe and out of this repository; losing it blocks future updates.
4. Build the release `.aab` and upload it in Play Console. New personal accounts must run a closed
   test (Google currently asks for a set number of testers over two weeks) before production.
5. Fill in: Data safety (see below), content rating questionnaire, target audience, privacy policy URL.

### iOS

1. On the Mac: install Xcode, then `npx cap open ios`.
2. In Signing & Capabilities choose your team; set the bundle identifier.
3. Run on an iPhone. Check the same four things, especially the camera prompt.
4. Product → Archive → Distribute to App Store Connect.
5. In App Store Connect fill in: App Privacy (see below), age rating, review notes with the server
   address and token, screenshots for the required iPhone sizes.

## Privacy answers

Based on how the app is built today:

- The app itself collects nothing for the publisher. No analytics, advertising or tracking SDKs.
- Camera images and the collection are sent to the server address the user enters.
- If **you** host a server for users, you then do receive their photos and collection, and the
  answers change: declare photos and user content as collected, and update the policy.

Host [docs/store/privacy-policy.md](docs/store/privacy-policy.md) at a public URL (both stores
require one) after filling in the contact details. Listing text is in
[docs/store/listing.md](docs/store/listing.md).

## Before the first submission

- [ ] Run both apps on real devices against a real server with real cards.
- [ ] Complete the real-photo evaluation in EVALUATION.md; a scanner that misidentifies cards will
      earn bad reviews fast.
- [ ] Name and bundle identifier decided and checked.
- [ ] Privacy policy hosted; support email or page available.
- [ ] Review server reachable over public HTTPS with a token.
- [ ] Screenshots made without official card art.
