# Calm Space — Application Architecture

## 1. Project Overview

Calm Space is a mental wellness Android application built with React Native, Expo Router, TypeScript, and Supabase.

The architecture should prioritize security, maintainability, clear responsibilities, and Android release compatibility.

## 2. Technology Stack

- **Frontend:** React Native, Expo, TypeScript
- **Navigation:** Expo Router
- **Backend:** Supabase
- **Database:** PostgreSQL
- **Authentication:** Supabase Auth
- **Backend Functions:** Supabase Edge Functions
- **Android Build:** Android Studio and Gradle

## 3. Existing Project Structure

```text
Calm-Space-Android/
├── app/                  # Screens and navigation routes
├── api/                  # Application API integrations
├── components/           # Reusable UI components
├── constants/            # Shared constants and styles
├── hooks/                # Custom React hooks
├── lib/                  # Utilities and integrations
├── providers/            # Authentication and shared contexts
├── types/                # TypeScript interfaces and types
├── assets/               # Fonts, images and static assets
├── supabase/
│   ├── functions/        # Server-side Edge Functions
│   └── migrations/       # PostgreSQL database changes
├── docs/                 # Technical documentation
├── scripts/              # Development utilities
├── __tests__/            # Automated tests
├── app.json
├── package.json
└── tsconfig.json
```

The generated `android/` directory currently exists locally and is excluded from Git tracking. A future decision is required on whether native configuration will be generated reproducibly or committed to the repository.

## 4. User Roles

The application supports these roles:

- Student
- Peer
- Expert
- Admin

**Security requirement:** Role permissions must be enforced by the backend and database, not only by hiding screens in the mobile interface.

## 5. Application Layers

### Presentation Layer

`app/` contains screens and navigation.

`components/` contains reusable interface elements.

### Application Logic

`hooks/` and `providers/` manage shared client-side behavior, session state, and data fetching.

### Data Access Layer

`api/` and `lib/` contain client-side integrations and shared utilities.

### Backend Layer

`supabase/functions/` handles server-side workflows.

`supabase/migrations/` contains database schema and security policy changes.

## 6. Security Architecture

Production requirements include:

- Secure authentication and session management
- Database Row Level Security (RLS)
- Server-side authorization for privileged operations
- Protection of journals, messages, and other sensitive information
- Environment variable and signing credential management
- Secure account deletion procedures
- Minimal Android permissions

Security controls must be tested before declaring the application production-ready.

## 7. Development Workflow

1. Create a feature branch.
2. Make focused changes.
3. Run TypeScript and lint checks.
4. Test affected application features.
5. Review security impact.
6. Merge reviewed changes into `main`.

## 8. Release Workflow

1. Verify dependencies and security issues.
2. Verify backend policies.
3. Test release build functionality.
4. Generate a signed Android App Bundle (`.aab`).
5. Complete Google Play privacy and policy requirements.
6. Upload to a Play Console testing track.
7. Validate the release before production rollout.

## 9. Maintainer

Varun Kumar

