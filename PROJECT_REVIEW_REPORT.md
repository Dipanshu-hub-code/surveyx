# Project Review Report & Viva Guide
## Punjab Civic & Election Research Portal (`SurveyX`)

> [!IMPORTANT]
> **Research & Compliance Mandate:** This platform is designed exclusively for **independent, non-partisan public-opinion and civic research** in Punjab, India. All seeded records are **sample demonstration data only** and do not represent official election predictions or results. The system is strictly prohibited from being used for voter intimidation, coercion, micro-targeting, or influencing individual voters.

---

## 1. Executive Summary

The **Punjab Civic & Election Research Portal** is a secure, mobile-first, trilingual (**English**, **Punjabi / ਪੰਜਾਬੀ**, **Hindi / हिन्दी**) Progressive Web App (PWA) built for authorized field survey teams and research administrators in Punjab.

It solves two core operational challenges:
1. **Fieldwork Data Collection (Surveyor Mobile Interface):** Enables surveyors to view assigned assembly constituency zones, start/stop working-hours GPS sharing, obtain mandatory two-party informed consent, collect minimal non-PII voter-opinion data, and work reliably **offline** using an **AES-GCM encrypted local queue** that syncs automatically when connectivity returns.
2. **Oversight, Quality Verification & Analytics (Admin Dashboard):** Gives administrators a live operational map with **official Survey of India boundaries**, automated GPS geofencing & anomaly detection, interactive demographic/issue analytics, filtered **CSV / Excel (`.xlsx`) / PDF** exports, immutable security **audit logs**, and **data-retention / GPS-purge** controls.

---

## 2. Technology Stack & Architecture

### 2.1 Core Stack ([package.json](file:///c:/Users/bansa/Downloads/surveyx/package.json))
| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Framework** | Next.js `15.1.6` (App Router) + React `19.0.0` | Full-stack SSR/CSR pages, middleware, and REST API routes |
| **Language** | TypeScript `5.7.3` | End-to-end type safety across UI, API, and geospatial logic |
| **Styling** | Tailwind CSS `4.0.0` (`@tailwindcss/postcss`) | Mobile-first responsive UI for surveyors and desktop analytics for admins |
| **Validation** | Zod `3.24.1` | Strict runtime schema validation for all API payloads |
| **Maps** | Leaflet `1.9.4` + Survey of India GeoJSONs + Esri / OSM | Official India boundary rendering, zone polygons, and live markers |
| **Local Database** | Node.js `node:sqlite` (`DatabaseSync`) | Zero-config SQLite persistence with WAL mode & foreign keys |
| **Production DB** | PostgreSQL 16 + PostGIS 3.4 | Spatial `GEOGRAPHY` columns, `GIST` indexes, `ST_Covers` / `ST_Distance` |
| **Exports** | SheetJS (`xlsx` `0.18.5`), `jsPDF` `2.5.2` + `jspdf-autotable` `3.8.4` | Excel (`.xlsx`), PDF report, and UTF-8 BOM CSV exports |
| **Icons** | `lucide-react` `0.468.0` | Accessible vector icons across mobile and desktop views |

### 2.2 System Architecture Diagram

```mermaid
flowchart LR
    S["Surveyor Mobile PWA (/surveyor)"] -->|"HTTPS + Consent-Gated GPS"| API["Next.js App Router APIs (/api/*)"]
    S <-->|"Offline AES-GCM Queue (localStorage)"| SW["Service Worker (/sw.js)"]
    A["Admin Dashboard (/admin)"] -->|"RBAC + Signed Cookie"| API
    MW["Next.js Middleware (src/middleware.ts)"] -->|"Auth Gate"| S
    MW -->|"Auth Gate"| A
    API -->|"node:crypto AES-256-GCM + scrypt"| DB[("SQLite (node:sqlite) / PostGIS")]
    API -->|"Immutable Events"| AUD["audit_logs Table"]
```

---

## 3. Database Design & Seeded Punjab Dataset

The project includes both a zero-config local SQLite engine ([src/lib/db.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/db.ts)) and a production PostgreSQL + PostGIS schema ([db/postgis-schema.sql](file:///c:/Users/bansa/Downloads/surveyx/db/postgis-schema.sql), [docker-compose.yml](file:///c:/Users/bansa/Downloads/surveyx/docker-compose.yml)).

### 3.1 Core Tables
1. **`users`**: Stores `id`, `employee_code`, `email`, `password_hash` (`scrypt`), `full_name`, `role` (`ADMIN`, `SUPERVISOR`, `SURVEYOR`), `preferred_lang`, `is_active`, `work_status` (`OFF_DUTY`, `ACTIVE`, `PAUSED`), `last_seen_at`, `failed_login_attempts`, `locked_until`.
2. **`districts` & `constituencies` & `survey_areas`**: Hierarchical Punjab geography:
   - **Districts (5 seeded):** Amritsar, Ludhiana, Jalandhar, Patiala, Bathinda.
   - **Constituencies (5 seeded):** AC-18 Amritsar East, AC-64 Ludhiana West, AC-37 Jalandhar Cantt, AC-115 Patiala Urban, AC-92 Bathinda Urban.
   - **Survey Areas (5 seeded):** Urban wards and rural villages with GeoJSON polygon boundaries (`boundary_geojson`) and center coordinates.
3. **`campaigns` & `surveyor_assignments`**: Active research campaigns and daily surveyor area targets.
4. **`surveyor_locations`**: Working-hours GPS pings (`latitude`, `longitude`, `accuracy_meters`, `inside_assigned_zone`, `distance_to_zone_meters`, `expires_at`).
5. **`surveys`**: Survey responses with `survey_uid`, broad demographic bands (`age_range`, `gender`, `occupation`, `education_level`, `household_band`), opinion fields (`voting_likelihood`, `preferred_party`, `previous_party`, `local_issues_json`), **AES-256-GCM encrypted** `feedback_encrypted`, `gps_lat_encrypted`, `gps_lng_encrypted`, mandatory consent flags (`surveyor_consent`, `respondent_consent`), `verification_status`, `verification_flags_json`, `is_anonymized`, and `gps_expires_at`.
6. **`retention_policies`**: Configurable `gps_retention_days` (default `30`), `survey_retention_days` (default `365`), and `last_purge_at`.
7. **`audit_logs`**: Immutable log of logins, failed logins, fieldwork start/stop, survey submissions, offline syncs, admin verifications/anonymizations/deletions, and data exports.

---

## 4. Detailed Functionality Breakdown

### 4.1 Authentication, RBAC & Security ([crypto.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/crypto.ts), [auth.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/auth.ts), [middleware.ts](file:///c:/Users/bansa/Downloads/surveyx/src/middleware.ts))
- **Password Hashing:** `crypto.scryptSync` with a random 16-byte salt per user and `crypto.timingSafeEqual` verification.
- **Strong Password Policy:** Enforces 10+ characters, uppercase, lowercase, number, and special character (`validatePasswordStrength`).
- **Brute-Force & Rate Limiting:** Locks user account for 15 minutes after 5 failed login attempts; sliding-window IP/user rate limiter ([rate-limit.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/rate-limit.ts)) protects `/api/auth/login`, `/api/surveyor/location`, and `/api/surveys`.
- **Signed Session Cookies:** HMAC-SHA256 signed `pb_survey_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production) with role-based expiry (`8h` for Admin, `12h` for Surveyor).
- **Server-Side Middleware:** Unauthenticated requests to `/surveyor/*` or `/admin/*` are redirected immediately to `/login` on the server.
- **Data Access Isolation:**
  - `SURVEYOR` only sees their own assigned zones and own submitted survey summaries—never other surveyors' locations or records.
  - Precise GPS coordinates are decrypted **only** for `ADMIN`; `SUPERVISOR` receives rounded coordinates (`2` decimal places).

### 4.2 Surveyor Mobile PWA ([surveyor/page.tsx](file:///c:/Users/bansa/Downloads/surveyx/src/app/surveyor/page.tsx))
- **Start / Stop Fieldwork Control:** Surveyors explicitly toggle fieldwork on/off after checking the fieldwork GPS consent box. No background location tracking occurs when `OFF_DUTY`.
- **Zone Status & GPS Verification:** Captures browser GPS (`navigator.geolocation`) and checks in real time whether the surveyor is inside or outside their assigned zone polygon.
- **Consent-Gated Survey Form:** Requires both **Surveyor Consent** and **Respondent Informed Consent** before submission. Collects zero PII (no respondent name, phone number, or house address).
- **Encrypted Offline Queue ([offline-queue.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/offline-queue.ts)):** Uses the browser **Web Crypto API (`SubtleCrypto` AES-GCM)** to encrypt pending surveys at rest in `localStorage`. Supports idempotent batch sync (`POST /api/surveys/sync`) deduplicated by `surveyUid`.
- **Service Worker ([sw.js](file:///c:/Users/bansa/Downloads/surveyx/public/sw.js)):** Caches app shell routes (`/surveyor`, `/login`, `/privacy`, `/manifest.json`) for offline availability.

### 4.3 Geospatial Verification & Official India Map ([geo.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo.ts), [LiveSurveyMap.tsx](file:///c:/Users/bansa/Downloads/surveyx/src/components/LiveSurveyMap.tsx))
- **Point-in-Polygon & Distance:** Uses ray-casting (`isPointInPolygon`) and equirectangular/Haversine boundary distance (`distanceToPolygonMeters`, `haversineDistanceMeters`) locally, matching the PostGIS `ST_Covers` / `ST_Distance` logic in `db/postgis-schema.sql`.
- **Anomaly Detection (`evaluateSurveyVerification`):**
  - `VERIFIED`: Inside assigned polygon, accuracy ≤ 100m, normal submission cadence.
  - `OUTSIDE_ZONE`: Coordinates outside assigned polygon (records distance in meters).
  - `LOW_ACCURACY`: GPS accuracy > 100m.
  - `SUSPICIOUS_PATTERN`: Multiple submissions from the same surveyor within 60 seconds (`RAPID_SUBMISSION_UNDER_60S`) or impossible travel speed > 120 km/h (`IMPOSSIBLE_TRAVEL`).
- **Official India Map Compliance:**
  - Bundles Survey of India outer boundary ([geo-india-boundary.json](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo-india-boundary.json)) and Indian states ([geo-india-states.json](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo-india-states.json)), covering all of **Jammu & Kashmir** (including PoK/Gilgit-Baltistan) and **Ladakh** (including Aksai Chin) up to `37.08°N`.
  - Uses border-free Esri satellite terrain at country/state zoom (`zoom < 11`) so OpenStreetMap's disputed international borders never appear, and switches to OpenStreetMap street tiles at local ward zoom (`zoom >= 11`) for street-level navigation.
  - Includes one-click presets: **Assigned Zone**, **Punjab**, **J&K & Ladakh**, and **All India**.

### 4.4 Admin Dashboard ([admin/page.tsx](file:///c:/Users/bansa/Downloads/surveyx/src/app/admin/page.tsx))
- **Analytics:** Filterable by District, Constituency, and Verification Status; renders KPI cards, 6 horizontal bar charts (Party Preference, Constituency, District, Local Issues, Age Range, Gender), and a Surveyor Productivity table.
- **Live Map:** Displays all active/paused/off-duty surveyors' latest positions, last-seen timestamps, survey counts, zone polygons, and color-coded survey records.
- **Survey Records:** Lists individual records with verification flags and Admin actions (`Verify`, `Anonymize`, `Delete`).
- **Campaigns & Areas:** View active campaigns, survey areas, and authorized users; create new campaigns and surveyor accounts.
- **Exports:** Filtered **CSV** (with UTF-8 BOM for Punjabi/Hindi Excel support), **Excel (`.xlsx`)**, and **PDF** report downloads, each logged in `audit_logs`.
- **Privacy & Retention:** Displays GPS retention window (`30 Days`) and provides one-click **Purge Expired Precise GPS Coordinates Now**.

---

## 5. Complete Backend API Reference

| Endpoint | Methods | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/auth/login` | `POST` | Public (Rate-limited) | Authenticates credentials, enforces lockout, sets signed cookie |
| `/api/auth/logout` | `POST` | Authenticated | Clears session cookie and logs `LOGOUT` |
| `/api/auth/me` | `GET` | Authenticated | Returns current user profile and work status |
| `/api/surveyor/workspace` | `GET` | `SURVEYOR`, `SUPERVISOR`, `ADMIN` | Returns only the caller's assigned zones and own recent surveys |
| `/api/surveyor/location` | `POST` | `SURVEYOR`, `SUPERVISOR`, `ADMIN` | Starts/stops fieldwork or logs consent-gated GPS ping |
| `/api/surveys` | `GET`, `POST` | `SURVEYOR`, `SUPERVISOR`, `ADMIN` | Lists filtered surveys (GPS restricted to Admin) / submits survey |
| `/api/surveys/sync` | `POST` | `SURVEYOR`, `SUPERVISOR`, `ADMIN` | Idempotent batch sync of encrypted offline survey queue |
| `/api/surveys/[id]` | `PATCH`, `DELETE` | `ADMIN` | Verifies, flags, anonymizes, or deletes a survey record |
| `/api/admin/analytics` | `GET` | `ADMIN`, `SUPERVISOR` | Aggregated chart metrics and surveyor productivity |
| `/api/admin/live-map` | `GET` | `ADMIN`, `SUPERVISOR` | Surveyor locations, zone polygons, and survey GPS points |
| `/api/admin/manage` | `GET`, `POST` | `GET`: Admin/Sup, `POST`: `ADMIN` | Lists/creates campaigns, areas, users, and assignments |
| `/api/admin/export` | `GET`, `POST` | `ADMIN`, `SUPERVISOR` | Streams UTF-8 BOM CSV and logs CSV/XLSX/PDF export events |
| `/api/admin/audit-logs` | `GET` | `ADMIN` | Returns latest 200 immutable security audit log entries |
| `/api/admin/retention` | `GET`, `PATCH`, `POST` | `ADMIN` | Views/updates retention policy and purges expired GPS data |

---

## 6. Project Review & Viva Questions & Answers (Detailed)

### Q1. What problem does this project solve, and how does it prevent misuse in elections?
**Answer:**  
Field election/civic surveys often suffer from two problems: (1) unverified data where surveyors submit fake forms from home instead of visiting the assigned ward/village, and (2) privacy/compliance risks when apps collect respondent names, phone numbers, or track surveyors 24/7.  
Our platform solves both by:
- Verifying every survey's GPS coordinates against the surveyor's assigned GeoJSON polygon and checking submission cadence.
- Enforcing **data minimization** (no names, phone numbers, or home addresses), **two-party informed consent**, **working-hours-only GPS sharing**, and an explicit **Non-Coercion Research Charter** ([/privacy](file:///c:/Users/bansa/Downloads/surveyx/src/app/privacy/page.tsx)).

---

### Q2. Why did you use `node:sqlite` locally while also providing a PostgreSQL + PostGIS schema?
**Answer:**  
Node.js v24 includes a built-in synchronous SQLite driver (`node:sqlite` `DatabaseSync`), which requires zero external database server or C++ native compilation on Windows/Render—making the demo immediately runnable. For production scale, [db/postgis-schema.sql](file:///c:/Users/bansa/Downloads/surveyx/db/postgis-schema.sql) and [docker-compose.yml](file:///c:/Users/bansa/Downloads/surveyx/docker-compose.yml) define PostgreSQL 16 + PostGIS 3.4 with `GEOGRAPHY(POLYGON, 4326)` columns, `GIST` spatial indexes, and the `verify_survey_location()` function (`ST_Covers`, `ST_Distance`).

---

### Q3. How does your GPS zone verification algorithm work in `src/lib/geo.ts`?
**Answer:**  
In `evaluateSurveyVerification()` ([geo.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo.ts)):
1. **Point-in-Polygon (`isPointInPolygon`):** Uses the **ray-casting algorithm** against the assigned `survey_area`'s GeoJSON polygon ring to determine `insideZone`.
2. **Boundary Distance (`distanceToPolygonMeters`):** If outside, projects coordinates locally and computes the shortest distance to each polygon edge segment in meters.
3. **Accuracy Check:** Flags `LOW_ACCURACY` if `accuracyMeters > 100`.
4. **Anomaly Detection:** Compares the current survey with the surveyor's previous survey (`gps_lat_encrypted`, `gps_lng_encrypted`, `collected_at`). If submitted within `< 60` seconds (`RAPID_SUBMISSION_UNDER_60S`) or if implied travel speed exceeds `120 km/h` over `> 1.5 km` (`IMPOSSIBLE_TRAVEL`), it flags `SUSPICIOUS_PATTERN`.

---

### Q4. How did you ensure the India map complies with the official Government of India / Survey of India boundaries?
**Answer:**  
Global OpenStreetMap raster tiles draw dashed Line of Control / Aksai Chin lines that do not match the official Survey of India map. To fix this in [LiveSurveyMap.tsx](file:///c:/Users/bansa/Downloads/surveyx/src/components/LiveSurveyMap.tsx):
1. We bundled Survey of India boundary GeoJSONs ([geo-india-boundary.json](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo-india-boundary.json) and [geo-india-states.json](file:///c:/Users/bansa/Downloads/surveyx/src/lib/geo-india-states.json)) directly into the app, covering full **Jammu & Kashmir** and **Ladakh** up to `37.08°N`.
2. At country, state, and regional zoom (`zoom < 11`), the map uses **Esri World Imagery** (border-free terrain) underneath the official Survey of India vector boundary and state borders—eliminating all disputed lines.
3. At local ward/street zoom (`zoom >= 11`), it switches to **OpenStreetMap** street tiles for local navigation while keeping assigned zone polygons visible.

---

### Q5. How is sensitive data encrypted at rest on both the server and the offline mobile device?
**Answer:**  
- **Server-Side ([crypto.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/crypto.ts)):** Precise GPS coordinates (`gps_lat_encrypted`, `gps_lng_encrypted`) and free-text feedback (`feedback_encrypted`) are encrypted using **AES-256-GCM** with a random 12-byte IV and authentication tag (`iv:tag:ciphertext`) derived via SHA-256 from `DATA_ENCRYPTION_KEY`.
- **Client-Side Offline Queue ([offline-queue.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/offline-queue.ts)):** When a surveyor is offline, surveys are encrypted in the browser using the **Web Crypto API (`crypto.subtle`) AES-GCM** with a device-local 256-bit key before being stored in `localStorage`.

---

### Q6. How do you prevent duplicate submissions when syncing the offline queue?
**Answer:**  
Each survey is assigned a unique `surveyUid` (e.g., `PB-2026-88028`) on the client when created. On sync (`POST /api/surveys/sync`), `insertVerifiedSurvey()` ([survey-service.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/survey-service.ts)) checks `SELECT id FROM surveys WHERE survey_uid = ?`. If it already exists, it returns `{ status: "duplicate", surveyUid }` idempotently without inserting a duplicate row, and the client removes it from the local queue.

---

### Q7. How are passwords stored and sessions authenticated?
**Answer:**  
- **Passwords:** Hashed using `crypto.scryptSync(password, salt, 64)` with a 16-byte random salt and verified with `crypto.timingSafeEqual` to prevent timing attacks.
- **Sessions:** `POST /api/auth/login` issues an **HMAC-SHA256** signed token stored in an `HttpOnly`, `SameSite=Lax` cookie (`pb_survey_session`) with an `exp` timestamp (`8h` for Admin, `12h` for Surveyor).
- **Middleware & API Guards:** [src/middleware.ts](file:///c:/Users/bansa/Downloads/surveyx/src/middleware.ts) blocks unauthenticated page access to `/surveyor` and `/admin`, while `requireRole()` in [src/lib/auth.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/auth.ts) verifies both the signature and that `users.is_active === 1` in the database on every API call.

---

### Q8. How do you protect surveyor and respondent privacy in the APIs?
**Answer:**  
1. **No Respondent PII:** The Zod schema (`SurveyCreateSchema`) intentionally has no fields for respondent name, phone number, Aadhaar/EPIC, or street address.
2. **Surveyor Isolation:** `/api/surveyor/workspace` and `GET /api/surveys` filter by `surveyor_id = auth.session.userId` when `role === "SURVEYOR"`, so a surveyor can never see another surveyor's location or submissions.
3. **Admin-Only Precise GPS:** In `GET /api/surveys` and `GET /api/admin/live-map`, precise GPS coordinates are only decrypted for `ADMIN`; `SUPERVISOR` receives coordinates rounded to 2 decimal places (`~1.1 km` precision).
4. **Retention & Purge:** `POST /api/admin/retention` nulls out `gps_lat_encrypted` / `gps_lng_encrypted` past `gps_retention_days` and deletes expired `surveyor_locations` pings.

---

### Q9. How does trilingual support (English, Punjabi, Hindi) work?
**Answer:**  
[src/lib/i18n.ts](file:///c:/Users/bansa/Downloads/surveyx/src/lib/i18n.ts) defines a typed `DICTIONARY` for `en`, `pa` (Gurmukhi), and `hi` (Devanagari), plus `t(lang, key)`. The language switcher in [PortalHeader.tsx](file:///c:/Users/bansa/Downloads/surveyx/src/components/PortalHeader.tsx) updates UI labels, consent notices, disclaimers, and form fields dynamically. In addition, CSV exports prepend a UTF-8 BOM (`\uFEFF`) in [export/route.ts](file:///c:/Users/bansa/Downloads/surveyx/src/app/api/admin/export/route.ts) so Punjabi and Hindi text opens cleanly in Microsoft Excel.

---

### Q10. What issues did you encounter during Render deployment and live testing, and how did you solve them?
**Answer:**  
1. **Render Build Error (`Cannot find module 'typescript'` / `@types/leaflet`):** Render sets `NODE_ENV=production` during `npm install`, skipping `devDependencies`. Moving `typescript`, `tailwindcss`, `@tailwindcss/postcss`, and `@types/*` into `dependencies` and pinning Node `24.20.0` (`.node-version` + `engines`) resolved the build.
2. **GeoJSON `net::ERR_CONNECTION_CLOSED`:** Fetching 500+ KB static `.geojson` files over HTTP occasionally dropped on Render's proxy. Bundling optimized GeoJSONs (`~250–397 KB`, gzipped `~60–95 KB`) directly via dynamic `import()` eliminated network failures.
3. **Map Init Race & Blank Edge Strips:** Guarded async Leaflet initialization with `initializingRef` and added `map.invalidateSize()` after preset switches.
4. **Audit Log Timezone Mismatch:** SQLite's `datetime('now')` omitted the `Z` suffix, causing JS `new Date()` to parse UTC as local time. Switching `writeAuditLog()` to `new Date().toISOString()` aligned Audit Logs and Survey Records to local time.

---

### Q11. How do you verify the codebase automatically?
**Answer:**  
We have an automated test suite in [tests/verify.test.ts](file:///c:/Users/bansa/Downloads/surveyx/tests/verify.test.ts) run via `npm test` (`node --experimental-strip-types`), verifying:
1. AES-256-GCM encryption/decryption, `scrypt` password hashing, password strength, and HMAC session token signing/tamper detection.
2. Geospatial point-in-polygon, boundary distance, `VERIFIED`, `OUTSIDE_ZONE`, `LOW_ACCURACY`, and `SUSPICIOUS_PATTERN` logic.
3. Survey of India boundary GeoJSON extent (`maxLat > 36.8`, `minLat < 7.0`, `minLng < 68.5`, `maxLng > 97.0`).

Combined with `npm run build` (TypeScript typechecking + Next.js production bundle across all 21 routes and middleware), all checks pass cleanly.
