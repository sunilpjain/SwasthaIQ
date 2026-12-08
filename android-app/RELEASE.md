# Android releases (DIG-46)

The app ships to testers through **Google Play internal testing**. EAS builds a signed Android App
Bundle, uploads it to the internal track, and pushes small JavaScript fixes over the air with
**Expo Updates**. Everything runs from GitHub Actions (`.github/workflows/release-android.yml`).

| Profile (`eas.json`) | Backend | Package                                 | Play track      | Update channel |
| -------------------- | ------- | --------------------------------------- | --------------- | -------------- |
| `development`        | dev     | `in.cognihealth.swasthyaiq.arihant.dev` | none (APK link) | `development`  |
| `dev-internal`       | dev     | `in.cognihealth.swasthyaiq.arihant.dev` | internal        | `dev`          |
| `demo`               | demo    | `in.cognihealth.swasthyaiq.arihant`     | internal        | `demo`         |

Version codes go up by themselves (`appVersionSource: remote`, `autoIncrement`). The
runtime version uses the **fingerprint** policy: each native build gets its own runtime version,
so an over-the-air update only reaches builds with exactly the same native code. A change to
native code (a new native module, the Expo SDK, `app.config.ts` plugins) needs a new build.

## One-time setup (Sunil)

These steps need your own Google and Expo accounts, so they can't be automated from here.

1. **Create the two apps in Play Console** (Google Play developer account from DIG-21):
   "SwasthyaIQ (dev)" for `in.cognihealth.swasthyaiq.arihant.dev` and "SwasthyaIQ" for
   `in.cognihealth.swasthyaiq.arihant`. Fill in the minimum store listing, the content rating and
   the data safety form (answers in [Data safety answers](#data-safety-answers) below). Keep both
   apps **internal testing only**.
2. **First upload by hand.** Google accepts uploads through the API only after the first bundle
   for an app has been uploaded in Play Console. Build each bundle once and upload the `.aab` to
   the internal testing track:

   ```bash
   cd android-app && npx eas-cli build --profile dev-internal --platform android
   ```

   ```bash
   cd android-app && npx eas-cli build --profile demo --platform android
   ```

   EAS keeps the upload keystore. Play App Signing holds the app signing key.

3. **Play service account for submits.** In Google Cloud, create a service account for the Play
   Developer API and invite it in Play Console (Users and permissions) with release rights for
   both apps. Download its JSON key and give it to EAS. EAS stores the key; don't commit it:

   ```bash
   cd android-app && npx eas-cli credentials --platform android
   ```

   Choose each build profile → Google Service Account → upload the key. Then delete the
   downloaded file.

4. **Expo token for CI.** Create a robot token in the `swasthyaiq` Expo account (Account settings →
   Access tokens) and add it to GitHub as the repository secret `EXPO_TOKEN`.
5. **Testers.** In each app's internal testing track, add the testers' Google accounts (you and
   the two doctors), then share the opt-in link. Testers install from the Play Store.
6. **Demo sign-in.** A demo build can sign in only after the `SwasthyaIQ-demo-Auth` stack is
   deployed and its Android client id is set in `src/config/env.ts`.
7. **App access for Google's review.** The app needs a login, so Play Console asks for one under
   App content → App access. Use the dedicated review account **`playreview`** on the dev
   environment, never a doctor's login. Set its password yourself (`infra/README.md`, "Set the
   passwords"), and enable the account in the admin dashboard while a review runs. Paste this
   into App access ("All or some functionality is restricted"):

   > This is a prototype for a clinic, used by invited staff only. All patients are synthetic.
   > Username: playreview
   > Password: (the password you set)
   > The account is a sample doctor with three synthetic patients (Sample Patient One, Two and
   > Three). To try the main flow: sign in → the Queue shows the three patients → tap Sample
   > Patient One → Start consult → enter a complaint on the Consult tab → open the Rx tab
   > ("Orders & Rx"), add a diagnosis and a medicine → Next: Review → Preview A4 → Sign & save.
   > The signed consultation summary opens as an A4 PDF that can be shared or printed.
   > Fingerprint unlock is optional; tap "Use password" if asked.

   The `playreview` account sees only its own synthetic patients; the doctors never see them.

## Data safety answers

Play Console → App content → Data safety, for both apps. Last checked **8 Dec 2026** (versionCode 6,
from main `dcda80f`). Recheck this list whenever a build adds a permission or a new kind of data,
and keep it in step with the privacy policy (`admin-web/site/privacy.html`).

**Overview**

- Does the app collect or share any of the required user data types? **Yes.**
- Is all user data encrypted in transit? **Yes** (HTTPS only).
- Do you provide a way for users to request that their data is deleted? **Yes**:
  https://dev.swasthyaiq.in/privacy.html#delete
- Shared with third parties: **none**. AWS (India), Sarvam AI (India) and Expo act as service
  providers on our behalf, which Play does not count as sharing.

**Data types**: all are _collected_, _not shared_ and _required_ (testers can't turn them off).
Purpose is **App functionality** unless the table says otherwise.

| Play category      | Data type                 | What it is in SwasthyaIQ                                                                                                                        | Ephemeral?                      |
| ------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Personal info      | Name                      | Synthetic patient names; staff display names                                                                                                    | No                              |
| Personal info      | Phone number              | Made-up patient phone numbers (optional when a doctor adds a patient, DIG-106)                                                                  | No                              |
| Personal info      | User IDs                  | Staff user names (purposes: App functionality, Account management)                                                                              | No                              |
| Personal info      | Other info                | Patient age and gender (M / F / Other)                                                                                                          | No                              |
| Health and fitness | Health info               | Consultation notes, dictation transcripts, diagnoses, prescriptions, test orders and lab results                                                | No                              |
| Photos and videos  | Photos                    | Scanned pages (DIG-62), visit photos taken with the camera or chosen from the gallery (DIG-94), report photos (DIG-65)                          | No                              |
| Audio              | Voice or sound recordings | Dictation (DIG-56): streamed to the server and on to Sarvam for speech-to-text. The audio is not stored; only its length and the transcript are | **Yes** (processed ephemerally) |
| Files and docs     | Files and docs            | Lab and other reports uploaded as PDF (DIG-65)                                                                                                  | No                              |
| App activity       | App interactions          | Usage measurements: counts, durations, short error codes; ids only, never patient text (purposes: App functionality, Analytics)                 | No                              |

**Not collected:** location, contacts, messages, financial info, web browsing, calendar, other
apps, device or advertising IDs, crash logs or diagnostics. Fingerprint unlock stays on the phone
and isn't data collection.

**Permissions in the bundle** (what Play's pre-launch report and review will see):
`RECORD_AUDIO` (dictation), `CAMERA` (Take photo, from versionCode 6), `USE_BIOMETRIC` /
`USE_FINGERPRINT` (unlock), `INTERNET`. Storage permissions are blocked; the gallery uses Android's
photo picker, which needs none. The microphone implies microphone hardware, so Play lists a few
devices as unsupported. That's expected.

## Releasing

- **Demo build:** push a version tag after 10 pm IST. The same tag also deploys the demo server
  (`deploy.yml`).

  ```bash
  git tag v0.2.0 && git push origin v0.2.0
  ```

- **Dev build to internal testing:** GitHub → Actions → release-android → Run workflow →
  action `build`, target `dev`.
- **Over-the-air fix (JavaScript only):** Actions → release-android → Run workflow → action
  `update`, target `dev`, `demo` (demo after 10 pm IST) or `development` (the phone-test APKs
  built with the `development` profile), with a short message. Phones get it
  on the next start of the app.
- **Quick test APK** (no Play Store): as before.

  ```bash
  cd android-app && npx eas-cli build --profile development --platform android --no-wait
  ```

## Rules

- Demo changes (tag builds and demo updates) run only after 10 pm IST; the workflow refuses earlier.
- No keys, tokens or keystores in the repository.
- Synthetic patients only; the store listing says "Prototype, not for clinical use".
