# 🌿 Calm Space App

Welcome to **Calm Space**, a modern mental wellness platform designed to provide a supportive environment for students, peer listeners, and mental health experts. Built with **React Native**, **Expo (SDK 55)**, and **Supabase**, Calm Space offers role-specific tools to manage mental well-being effectively.

---

## ✨ Key Features

- 🧘 **Personalized Experience**: Tailored dashboards for Students, Peer Listeners, and Experts.
- 💬 **Support and resources**: Book support sessions and explore wellbeing resources. An AI chatbot backend is **not included** in this repository and is not started by the app scripts.
- 📊 **Mood Tracking**: Visualize your emotional journey with interactive charts and insights.
- 📅 **Session Management**: Easily book and manage appointments with mental health professionals.
- 🔒 **Security controls under verification**: Supabase Auth, SecureStore session persistence, server-side Edge Functions and optional device-security checks. Live database RLS, storage policies, account deletion and role authorization must be tested before production release.
- 📂 **Resource Library**: Access a curated collection of wellness articles, audios, and videos.

---

## 🛠️ Tech Stack

- **Frontend**: React Native, Expo (SDK 55), TypeScript, Expo Router
- **State Management**: React Context, TanStack Query (React Query)
- **Styling**: Native CSS, React Native Paper
- **Backend / Auth**: Supabase (Auth, PostgreSQL, Storage, Edge Functions)
- **Visuals**: React Native Skia, SVG, Chart Kit
- **Hardware Protection**: JailMonkey (Security hardening for production)

---

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (LTS)
- [npm](https://www.npmjs.com/)
- Android Studio/emulator or a physical Android device with an Expo development build (`expo-dev-client`); Expo Go does not support all required native modules.

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/ivarun21/Calm-Space-iOS.git
   cd Calm-Space-iOS
   ```

2. **Install dependencies**:
   ```bash
   npm ci
   ```

3. **Configure Environment Variables**:
   Copy `.env.example` to a local `.env` file and fill in your environment's public Supabase URL and anon/publishable key. Never put a service-role or secret key in `EXPO_PUBLIC_*` variables:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=YOUR_SUPABASE_URL
   EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   ```

---

## 🔐 Database & Security Setup (CRITICAL)

**Do not run a schema export or the SQL files against production as an initial setup script.** This repository contains legacy migrations but does not have a verified reproducible clean-install baseline or evidence of live RLS policies. First compare the actual Supabase database, migrations, table permissions, storage policies and function versions in a staging project, take a restorable backup, then deploy reviewed changes.

The app uses these Edge Functions: `book-session`, `send-push`, and `delete-user-auth`. Deploy each to the correct Supabase project only after validating its database dependencies, authorization and environment secrets. Service-role keys belong only in the server environment, never in Expo source or `.env` variables exposed with `EXPO_PUBLIC_`.

---

## 🏃 Running the App

### Mobile App (Expo)
To start the Expo development server:
```bash
npx expo start --dev-client
```

### Android Studio builds (no EAS login or cloud build required)

Expo SDK and Expo Router remain installed because this React Native app uses
their navigation, native modules and Android project generation. **EAS Build,
EAS Submit and over-the-air Expo Updates are not used.** App changes ship in
your next APK/AAB.

1. If the local `android/` folder does not exist, generate it from the
   project root with `npm run android:prebuild`. Do **not** run
   `expo prebuild --clean` on an existing modified Android Studio project:
   that can delete manual native changes.
2. Open the **android/** folder in Android Studio, sync Gradle and select the
   appropriate Android build variant.
3. For Google Play, configure your **existing Play upload signing key** in
   the native release configuration. Keep keystore files and passwords
   outside Git. The default generated debug signing key is **not** suitable
   for a Play Store upload.
4. In Android Studio, use **Build > Generate Signed Bundle / APK** and choose
   **Android App Bundle** for Play, or **APK** for local distribution.
5. Optional local Gradle tasks from the project root (release signing must
   already be configured in `android/`):
   ```bash
   npm run build:android
   npm run build:apk
   ```
   These use your local Gradle wrapper, not EAS. Preflight:
   `npm run check:android`.

On a machine where `android/` already exists, review and carefully sync
app-config changes into native files before the next release; regenerating
native code may overwrite custom Android Studio edits.

**Push notifications:** This app still uses the **Expo Push Service**, which
needs an Expo Push project ID (`expo.extra.expoPushProjectId`). That public
identifier is retained from the existing configuration and its ownership must
be validated before relying on production push delivery. It is unrelated to
EAS building/signing. No Expo account login is needed to compile locally.

---

## 📂 Project Structure

- `/app`: Root of the Expo Router, contains all screens and navigation logic.
- `/supabase`: Contains database migrations and Edge Functions.
- `/api`: Centralized API hooks and services (React Query).
- `/components`: Reusable UI components.
- `/hooks`: Custom React hooks for global logic.
- `/lib`: Utility libraries (Supabase client, logging, storage service).
- `/assets`: Images, fonts, and other static resources.
- `/providers`: Context providers for global state (Auth, Query).

---

## 🧪 Testing

The app includes unit and security tests. To run them:
```bash
npm test -- --runInBand
```

---

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

*“Providing a safe space for your mental journey.”*

## iOS

React Native / Expo iOS app for SGT University. Bundle ID: com.calmspace.helpdeskapp. Build via cloud builder (EAS/Codemagic/GitHub Actions macOS) — Windows cannot build IPA locally.
