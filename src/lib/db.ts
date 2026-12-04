import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";
import { encryptText, hashPassword } from "./crypto";
import { evaluateSurveyVerification, GeoPolygon } from "./geo";
import { PUNJAB_117_CONSTITUENCIES, PUNJAB_DISTRICTS } from "./punjab-constituencies";

export interface AppDb {
  mode: "postgres" | "sqlite";
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
}

const DB_PATH = path.resolve(
  process.cwd(),
  process.env.LOCAL_SQLITE_PATH || "./data/punjab_survey.db"
);

let dbPromise: Promise<AppDb> | null = null;

function convertSqlForPg(sql: string): string {
  let out = sql.trim();

  // Translate SQLite INSERT OR IGNORE -> PostgreSQL ON CONFLICT DO NOTHING
  if (/^INSERT\s+OR\s+IGNORE\s+INTO/i.test(out)) {
    out = out.replace(/^INSERT\s+OR\s+IGNORE\s+INTO/i, "INSERT INTO");
    if (!/ON\s+CONFLICT/i.test(out)) {
      out = `${out} ON CONFLICT DO NOTHING`;
    }
  }

  // Convert ? placeholders to $1, $2, ...
  let idx = 0;
  out = out.replace(/\?/g, () => `$${++idx}`);
  return out;
}

export function getDb(): Promise<AppDb> {
  if (!dbPromise) {
    dbPromise = initAppDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

async function initAppDb(): Promise<AppDb> {
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const isLocal =
      databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1");
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
    });

    await initPgSchema(pool);

    const pgDb: AppDb = {
      mode: "postgres",
      async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        const res = await pool.query(convertSqlForPg(sql), params);
        return res.rows[0] as T | undefined;
      },
      async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        const res = await pool.query(convertSqlForPg(sql), params);
        return res.rows as T[];
      },
      async run(sql: string, ...params: unknown[]) {
        const res = await pool.query(convertSqlForPg(sql), params);
        return { changes: res.rowCount ?? 0 };
      },
    };

    await seedIfEmpty(pgDb);
    await ensurePunjabGeography(pgDb);
    return pgDb;
  }

  // Local SQLite fallback (zero-config when DATABASE_URL is not set)
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new DatabaseSync(DB_PATH);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  initSqliteSchema(sqlite);

  const sqliteDb: AppDb = {
    mode: "sqlite",
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      return sqlite.prepare(sql).get(...(params as never[])) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]) {
      return sqlite.prepare(sql).all(...(params as never[])) as T[];
    },
    async run(sql: string, ...params: unknown[]) {
      const res = sqlite.prepare(sql).run(...(params as never[]));
      return { changes: Number(res.changes ?? 0) };
    },
  };

  await seedIfEmpty(sqliteDb);
  await ensurePunjabGeography(sqliteDb);
  return sqliteDb;
}

async function initPgSchema(pool: Pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      employee_code TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'SUPERVISOR', 'SURVEYOR')),
      preferred_lang TEXT NOT NULL DEFAULT 'en',
      is_active INTEGER NOT NULL DEFAULT 1,
      work_status TEXT NOT NULL DEFAULT 'OFF_DUTY' CHECK (work_status IN ('OFF_DUTY', 'ACTIVE', 'PAUSED')),
      last_seen_at TEXT,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
    );

    CREATE TABLE IF NOT EXISTS districts (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS constituencies (
      id TEXT PRIMARY KEY,
      district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
      ac_number INTEGER UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS survey_areas (
      id TEXT PRIMARY KEY,
      constituency_id TEXT NOT NULL REFERENCES constituencies(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      village_or_ward TEXT NOT NULL,
      area_type TEXT NOT NULL CHECK (area_type IN ('URBAN_WARD', 'RURAL_VILLAGE')),
      boundary_geojson TEXT NOT NULL,
      center_lat DOUBLE PRECISION NOT NULL,
      center_lng DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title_en TEXT NOT NULL,
      title_pa TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description TEXT NOT NULL,
      election_type TEXT NOT NULL DEFAULT 'VIDHAN_SABHA',
      status TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      questionnaire_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
    );

    CREATE TABLE IF NOT EXISTS surveyor_assignments (
      id TEXT PRIMARY KEY,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      survey_area_id TEXT NOT NULL REFERENCES survey_areas(id) ON DELETE CASCADE,
      assigned_date TEXT NOT NULL,
      target_surveys INTEGER NOT NULL DEFAULT 20,
      status TEXT NOT NULL DEFAULT 'ASSIGNED'
    );

    CREATE TABLE IF NOT EXISTS surveyor_locations (
      id TEXT PRIMARY KEY,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      survey_area_id TEXT REFERENCES survey_areas(id),
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      accuracy_meters DOUBLE PRECISION NOT NULL,
      inside_assigned_zone INTEGER NOT NULL,
      distance_to_zone_meters DOUBLE PRECISION NOT NULL DEFAULT 0,
      fieldwork_active INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS surveys (
      id TEXT PRIMARY KEY,
      survey_uid TEXT UNIQUE NOT NULL,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id),
      surveyor_id TEXT NOT NULL REFERENCES users(id),
      district_id TEXT NOT NULL REFERENCES districts(id),
      constituency_id TEXT NOT NULL REFERENCES constituencies(id),
      survey_area_id TEXT NOT NULL REFERENCES survey_areas(id),
      village_or_ward TEXT NOT NULL,
      age_range TEXT NOT NULL,
      gender TEXT NOT NULL,
      occupation TEXT NOT NULL,
      education_level TEXT,
      household_band TEXT,
      voting_likelihood TEXT NOT NULL,
      preferred_party TEXT NOT NULL,
      previous_party TEXT,
      local_issues_json TEXT NOT NULL DEFAULT '[]',
      feedback_encrypted TEXT,
      custom_answers_json TEXT NOT NULL DEFAULT '{}',
      surveyor_consent INTEGER NOT NULL,
      respondent_consent INTEGER NOT NULL,
      consent_timestamp TEXT NOT NULL,
      gps_lat_encrypted TEXT,
      gps_lng_encrypted TEXT,
      gps_accuracy_meters DOUBLE PRECISION,
      distance_to_zone_meters DOUBLE PRECISION,
      verification_status TEXT NOT NULL,
      verification_flags_json TEXT NOT NULL DEFAULT '[]',
      is_anonymized INTEGER NOT NULL DEFAULT 0,
      collected_at TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      gps_expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS retention_policies (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      gps_retention_days INTEGER NOT NULL DEFAULT 30,
      survey_retention_days INTEGER NOT NULL DEFAULT 365,
      auto_anonymize_enabled INTEGER NOT NULL DEFAULT 1,
      last_purge_at TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::text
    );

    CREATE TABLE IF NOT EXISTS route_points (
      id TEXT PRIMARY KEY,
      point_uid TEXT UNIQUE NOT NULL,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assignment_id TEXT REFERENCES surveyor_assignments(id) ON DELETE SET NULL,
      survey_area_id TEXT REFERENCES survey_areas(id) ON DELETE SET NULL,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      accuracy_meters DOUBLE PRECISION,
      speed_mps DOUBLE PRECISION,
      inside_assigned_zone INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_route_points_surveyor_task
      ON route_points (surveyor_id, assignment_id, recorded_at ASC);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_uid TEXT UNIQUE NOT NULL,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      survey_area_id TEXT REFERENCES survey_areas(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED')),
      admin_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function initSqliteSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      employee_code TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'SUPERVISOR', 'SURVEYOR')),
      preferred_lang TEXT NOT NULL DEFAULT 'en',
      is_active INTEGER NOT NULL DEFAULT 1,
      work_status TEXT NOT NULL DEFAULT 'OFF_DUTY' CHECK (work_status IN ('OFF_DUTY', 'ACTIVE', 'PAUSED')),
      last_seen_at TEXT,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS districts (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS constituencies (
      id TEXT PRIMARY KEY,
      district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
      ac_number INTEGER UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS survey_areas (
      id TEXT PRIMARY KEY,
      constituency_id TEXT NOT NULL REFERENCES constituencies(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_pa TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      village_or_ward TEXT NOT NULL,
      area_type TEXT NOT NULL CHECK (area_type IN ('URBAN_WARD', 'RURAL_VILLAGE')),
      boundary_geojson TEXT NOT NULL,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title_en TEXT NOT NULL,
      title_pa TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description TEXT NOT NULL,
      election_type TEXT NOT NULL DEFAULT 'VIDHAN_SABHA',
      status TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED')),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      questionnaire_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS surveyor_assignments (
      id TEXT PRIMARY KEY,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      survey_area_id TEXT NOT NULL REFERENCES survey_areas(id) ON DELETE CASCADE,
      assigned_date TEXT NOT NULL,
      target_surveys INTEGER NOT NULL DEFAULT 20,
      status TEXT NOT NULL DEFAULT 'ASSIGNED'
    );

    CREATE TABLE IF NOT EXISTS surveyor_locations (
      id TEXT PRIMARY KEY,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      survey_area_id TEXT REFERENCES survey_areas(id),
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy_meters REAL NOT NULL,
      inside_assigned_zone INTEGER NOT NULL,
      distance_to_zone_meters REAL NOT NULL DEFAULT 0,
      fieldwork_active INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS surveys (
      id TEXT PRIMARY KEY,
      survey_uid TEXT UNIQUE NOT NULL,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id),
      surveyor_id TEXT NOT NULL REFERENCES users(id),
      district_id TEXT NOT NULL REFERENCES districts(id),
      constituency_id TEXT NOT NULL REFERENCES constituencies(id),
      survey_area_id TEXT NOT NULL REFERENCES survey_areas(id),
      village_or_ward TEXT NOT NULL,
      age_range TEXT NOT NULL,
      gender TEXT NOT NULL,
      occupation TEXT NOT NULL,
      education_level TEXT,
      household_band TEXT,
      voting_likelihood TEXT NOT NULL,
      preferred_party TEXT NOT NULL,
      previous_party TEXT,
      local_issues_json TEXT NOT NULL DEFAULT '[]',
      feedback_encrypted TEXT,
      surveyor_consent INTEGER NOT NULL,
      respondent_consent INTEGER NOT NULL,
      consent_timestamp TEXT NOT NULL,
      gps_lat_encrypted TEXT,
      gps_lng_encrypted TEXT,
      gps_accuracy_meters REAL,
      distance_to_zone_meters REAL,
      verification_status TEXT NOT NULL,
      verification_flags_json TEXT NOT NULL DEFAULT '[]',
      custom_answers_json TEXT NOT NULL DEFAULT '{}',
      is_anonymized INTEGER NOT NULL DEFAULT 0,
      collected_at TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      gps_expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS retention_policies (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      gps_retention_days INTEGER NOT NULL DEFAULT 30,
      survey_retention_days INTEGER NOT NULL DEFAULT 365,
      auto_anonymize_enabled INTEGER NOT NULL DEFAULT 1,
      last_purge_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS route_points (
      id TEXT PRIMARY KEY,
      point_uid TEXT UNIQUE NOT NULL,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assignment_id TEXT REFERENCES surveyor_assignments(id) ON DELETE SET NULL,
      survey_area_id TEXT REFERENCES survey_areas(id) ON DELETE SET NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy_meters REAL,
      speed_mps REAL,
      inside_assigned_zone INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_route_points_surveyor_task
      ON route_points (surveyor_id, assignment_id, recorded_at ASC);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_uid TEXT UNIQUE NOT NULL,
      surveyor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      survey_area_id TEXT REFERENCES survey_areas(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED')),
      admin_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  try {
    db.exec("ALTER TABLE campaigns ADD COLUMN election_type TEXT NOT NULL DEFAULT 'VIDHAN_SABHA';");
  } catch {
    // Column already exists
  }
  try {
    db.exec("ALTER TABLE surveys ADD COLUMN custom_answers_json TEXT NOT NULL DEFAULT '{}';");
  } catch {
    // Column already exists
  }
}

function makeBoxPolygon(lat: number, lng: number, dLat = 0.014, dLng = 0.018): GeoPolygon {
  return {
    type: "Polygon",
    coordinates: [
      [
        [lng - dLng, lat - dLat],
        [lng + dLng, lat - dLat],
        [lng + dLng, lat + dLat],
        [lng - dLng, lat + dLat],
        [lng - dLng, lat - dLat],
      ],
    ],
  };
}

async function seedIfEmpty(db: AppDb) {
  const row = await db.get<{ cnt: number | string }>("SELECT COUNT(*) as cnt FROM users");
  if (Number(row?.cnt ?? 0) > 0) return;

  const now = new Date();
  const iso = (offsetMinutes = 0) =>
    new Date(now.getTime() + offsetMinutes * 60000).toISOString();
  const expiresIso = (days = 30) =>
    new Date(now.getTime() + days * 86400000).toISOString();
  const today = now.toISOString().slice(0, 10);

  await db.run(
    `INSERT OR IGNORE INTO retention_policies (id, gps_retention_days, survey_retention_days, auto_anonymize_enabled, updated_at)
     VALUES (1, 30, 365, 1, ?)`,
    iso()
  );

  const adminPass = hashPassword("Admin@Punjab2026!");
  const survPass = hashPassword("Survey@Punjab2026!");

  const userRows = [
    ["usr-admin-1", "PB-ADM-001", "admin@punjabsurvey.org", adminPass, "Dr. Harpreet Singh Gill", "ADMIN", "en", "ACTIVE", iso(-2)],
    ["usr-surv-1", "PB-SRV-101", "gurpreet@punjabsurvey.org", survPass, "Gurpreet Kaur Sandhu", "SURVEYOR", "pa", "ACTIVE", iso(-4)],
    ["usr-surv-2", "PB-SRV-102", "rajinder@punjabsurvey.org", survPass, "Rajinder Sharma", "SURVEYOR", "hi", "ACTIVE", iso(-9)],
    ["usr-surv-3", "PB-SRV-103", "maninder@punjabsurvey.org", survPass, "Maninder Singh Brar", "SURVEYOR", "pa", "PAUSED", iso(-28)],
    ["usr-surv-4", "PB-SRV-104", "simran@punjabsurvey.org", survPass, "Simranjit Kaur Bajwa", "SURVEYOR", "en", "OFF_DUTY", iso(-180)],
  ];
  for (const u of userRows) {
    await db.run(
      `INSERT OR IGNORE INTO users (id, employee_code, email, password_hash, full_name, role, preferred_lang, is_active, work_status, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ...u
    );
  }

  for (const d of PUNJAB_DISTRICTS) {
    await db.run(
      `INSERT OR IGNORE INTO districts (id, code, name_en, name_pa, name_hi) VALUES (?, ?, ?, ?, ?)`,
      d.id,
      d.code,
      d.name_en,
      d.name_pa,
      d.name_hi
    );
  }
  for (const c of PUNJAB_117_CONSTITUENCIES) {
    const id = c.id || `ac-${String(c.ac_number).padStart(3, "0")}`;
    await db.run(
      `INSERT OR IGNORE INTO constituencies (id, district_id, ac_number, name_en, name_pa, name_hi) VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      c.district_id,
      c.ac_number,
      c.name_en,
      c.name_en,
      c.name_en
    );
  }

  const areas = [
    { id: "area-asr-1", ac: "ac-asr-e", code: "ASR-E-W14", en: "Ward 14 - Ranjit Avenue & Verka", pa: "ਵਾਰਡ 14 - ਰਣਜੀਤ ਐਵੇਨਿਊ ਅਤੇ ਵੇਰਕਾ", hi: "वार्ड 14 - रंजीत एवेन्यू और वेरका", vw: "Ward 14 (Verka)", type: "URBAN_WARD", lat: 31.6535, lng: 74.8975 },
    { id: "area-ldh-1", ac: "ac-ldh-w", code: "LDH-W-W52", en: "Ward 52 - Sarabha Nagar & BRS Nagar", pa: "ਵਾਰਡ 52 - ਸਰਾਭਾ ਨਗਰ ਅਤੇ ਬੀਆਰਐਸ ਨਗਰ", hi: "वार्ड 52 - सराभा नगर और बीआरएस नगर", vw: "Ward 52 (Sarabha Nagar)", type: "URBAN_WARD", lat: 30.8925, lng: 75.8225 },
    { id: "area-jal-1", ac: "ac-jal-c", code: "JAL-C-V08", en: "Village Jamsher Khas & Cantt Belt", pa: "ਪਿੰਡ ਜਮਸ਼ੇਰ ਖਾਸ ਅਤੇ ਛਾਉਣੀ ਖੇਤਰ", hi: "गांव जमशेर खास और छावनी क्षेत्र", vw: "Jamsher Khas", type: "RURAL_VILLAGE", lat: 31.2815, lng: 75.6225 },
    { id: "area-pat-1", ac: "ac-pat-u", code: "PAT-U-W21", en: "Ward 21 - Model Town & Urban Estate", pa: "ਵਾਰਡ 21 - ਮਾਡਲ ਟਾਊਨ ਅਤੇ ਅਰਬਨ ਅਸਟੇਟ", hi: "वार्ड 21 - मॉडल टाउन और अर्बन एस्टेट", vw: "Ward 21 (Model Town)", type: "URBAN_WARD", lat: 30.3398, lng: 76.3869 },
    { id: "area-bti-1", ac: "ac-bti-u", code: "BTI-U-W09", en: "Ward 9 - Civil Lines & Goniana Road", pa: "ਵਾਰਡ 9 - ਸਿਵਲ ਲਾਈਨਜ਼ ਅਤੇ ਗੋਨਿਆਣਾ ਰੋਡ", hi: "वार्ड 9 - सिविल लाइंस और गोनियाना रोड", vw: "Ward 9 (Civil Lines)", type: "URBAN_WARD", lat: 30.211, lng: 74.9455 },
  ];

  const areaPolygons = new Map<string, GeoPolygon>();
  for (const a of areas) {
    const poly = makeBoxPolygon(a.lat, a.lng, 0.015, 0.02);
    areaPolygons.set(a.id, poly);
    await db.run(
      `INSERT OR IGNORE INTO survey_areas (id, constituency_id, code, name_en, name_pa, name_hi, village_or_ward, area_type, boundary_geojson, center_lat, center_lng)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      a.id,
      a.ac,
      a.code,
      a.en,
      a.pa,
      a.hi,
      a.vw,
      a.type,
      JSON.stringify(poly),
      a.lat,
      a.lng
    );
  }

  const questionnaire = {
    version: "2026.1",
    questions: [
      { id: "age_range", required: true },
      { id: "gender", required: true },
      { id: "occupation", required: true },
      { id: "voting_likelihood", required: true },
      { id: "preferred_party", required: true },
      { id: "previous_party", required: false },
      { id: "local_issues", required: true, multi: true },
      { id: "feedback", required: false },
    ],
  };

  await db.run(
    `INSERT OR IGNORE INTO campaigns (id, code, title_en, title_pa, title_hi, description, election_type, status, start_date, end_date, questionnaire_json)
     VALUES (?, ?, ?, ?, ?, ?, 'CIVIC_RESEARCH', 'ACTIVE', ?, ?, ?)`,
    "camp-pb-2026",
    "PB-CIVIC-2026-Q4",
    "Punjab Civic Priorities & Voter Sentiment Study (Demo)",
    "ਪੰਜਾਬ ਨਾਗਰਿਕ ਤਰਜੀਹਾਂ ਅਤੇ ਵੋਟਰ ਵਿਚਾਰ ਅਧਿਐਨ (ਡੈਮੋ)",
    "पंजाब नागरिक प्राथमिकताएं एवं मतदाता विचार अध्ययन (डेमो)",
    "Independent non-partisan research study on local civic issues and voter priorities across Punjab assembly constituencies. Sample demonstration data only.",
    today,
    "2026-12-31",
    JSON.stringify(questionnaire)
  );

  const assignRows = [
    ["asgn-1", "usr-surv-1", "area-asr-1", today, 25, "IN_PROGRESS"],
    ["asgn-2", "usr-surv-2", "area-ldh-1", today, 25, "IN_PROGRESS"],
    ["asgn-3", "usr-surv-3", "area-jal-1", today, 20, "IN_PROGRESS"],
    ["asgn-4", "usr-surv-4", "area-pat-1", today, 20, "ASSIGNED"],
  ];
  for (const asgn of assignRows) {
    await db.run(
      `INSERT OR IGNORE INTO surveyor_assignments (id, surveyor_id, campaign_id, survey_area_id, assigned_date, target_surveys, status)
       VALUES (?, ?, 'camp-pb-2026', ?, ?, ?, ?)`,
      ...asgn
    );
  }

  const locRows = [
    ["loc-1", "usr-surv-1", "area-asr-1", 31.6542, 74.8982, 12.5, 1, 0, iso(-4), expiresIso(30)],
    ["loc-2", "usr-surv-2", "area-ldh-1", 30.8938, 75.8211, 18.0, 1, 0, iso(-9), expiresIso(30)],
    ["loc-3", "usr-surv-3", "area-jal-1", 31.3245, 75.5762, 24.0, 0, 4150, iso(-28), expiresIso(30)],
  ];
  for (const loc of locRows) {
    await db.run(
      `INSERT OR IGNORE INTO surveyor_locations (id, surveyor_id, survey_area_id, latitude, longitude, accuracy_meters, inside_assigned_zone, distance_to_zone_meters, fieldwork_active, recorded_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ...loc
    );
  }

  const parties = [
    "AAP (Aam Aadmi Party)",
    "INC (Indian National Congress)",
    "SAD (Shiromani Akali Dal)",
    "BJP (Bharatiya Janata Party)",
    "Independent / Other",
    "Undecided",
  ];
  const ages = ["18-25", "26-35", "36-45", "46-60", "60+"];
  const genders = ["Female", "Male", "Prefer not to say"];
  const occupations = ["Farmer / Agriculture", "Small Business", "Salaried / Govt", "Student", "Homemaker", "Daily Wage / Trade"];
  const likelihoods = ["Definitely will vote", "Likely to vote", "Undecided", "Unlikely to vote"];
  const issuePool = ["Employment", "Farming & MSP", "Education", "Healthcare", "Roads & Transport", "Safety & Law", "Inflation"];

  const sampleDefs = [
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.652, lng: 74.896, acc: 11, mins: -240, party: 0, age: 1, gen: 0, occ: 2, lik: 0, iss: [0, 2, 3], fb: "Need better primary healthcare clinic timings." },
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.655, lng: 74.899, acc: 14, mins: -210, party: 1, age: 2, gen: 1, occ: 1, lik: 0, iss: [6, 4], fb: "Wholesale market road repair is urgent." },
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.651, lng: 74.901, acc: 9, mins: -180, party: 5, age: 0, gen: 0, occ: 3, lik: 2, iss: [0, 2], fb: "Youth skill training centers needed locally." },
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.656, lng: 74.894, acc: 16, mins: -150, party: 3, age: 3, gen: 1, occ: 1, lik: 0, iss: [5, 6], fb: "Street lighting and drainage improvement." },
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.654, lng: 74.898, acc: 12, mins: -120, party: 0, age: 1, gen: 0, occ: 4, lik: 1, iss: [3, 6], fb: "Electricity bill relief helped household budget." },
    { surv: "usr-surv-1", dist: "dist-asr", ac: "ac-asr-e", area: "area-asr-1", vw: "Ward 14 (Verka)", lat: 31.653, lng: 74.895, acc: 15, mins: -90, party: 2, age: 4, gen: 1, occ: 0, lik: 0, iss: [1, 4], fb: "Canal water availability for nearby farms." },

    { surv: "usr-surv-2", dist: "dist-ldh", ac: "ac-ldh-w", area: "area-ldh-1", vw: "Ward 52 (Sarabha Nagar)", lat: 30.891, lng: 75.821, acc: 13, mins: -220, party: 1, age: 2, gen: 1, occ: 1, lik: 0, iss: [6, 0], fb: "Industrial MSME power tariff concerns." },
    { surv: "usr-surv-2", dist: "dist-ldh", ac: "ac-ldh-w", area: "area-ldh-1", vw: "Ward 52 (Sarabha Nagar)", lat: 30.894, lng: 75.824, acc: 10, mins: -190, party: 0, age: 0, gen: 0, occ: 3, lik: 1, iss: [0, 2, 4], fb: "Public bus connectivity to university." },
    { surv: "usr-surv-2", dist: "dist-ldh", ac: "ac-ldh-w", area: "area-ldh-1", vw: "Ward 52 (Sarabha Nagar)", lat: 30.893, lng: 75.819, acc: 19, mins: -160, party: 3, age: 3, gen: 1, occ: 1, lik: 0, iss: [5, 6], fb: "Traffic management near Ferozepur Road." },
    { surv: "usr-surv-2", dist: "dist-ldh", ac: "ac-ldh-w", area: "area-ldh-1", vw: "Ward 52 (Sarabha Nagar)", lat: 30.895, lng: 75.825, acc: 14, mins: -130, party: 5, age: 1, gen: 0, occ: 2, lik: 2, iss: [3, 2], fb: "Still evaluating local candidates." },
    { surv: "usr-surv-2", dist: "dist-ldh", ac: "ac-ldh-w", area: "area-ldh-1", vw: "Ward 52 (Sarabha Nagar)", lat: 30.892, lng: 75.823, acc: 145, mins: -100, party: 0, age: 2, gen: 1, occ: 5, lik: 1, iss: [6, 3], fb: "Indoor GPS signal was weak." },

    { surv: "usr-surv-3", dist: "dist-jal", ac: "ac-jal-c", area: "area-jal-1", vw: "Jamsher Khas", lat: 31.282, lng: 75.623, acc: 18, mins: -200, party: 2, age: 3, gen: 1, occ: 0, lik: 0, iss: [1, 4], fb: "Crop diversification support and mandi roads." },
    { surv: "usr-surv-3", dist: "dist-jal", ac: "ac-jal-c", area: "area-jal-1", vw: "Jamsher Khas", lat: 31.280, lng: 75.621, acc: 20, mins: -170, party: 0, age: 1, gen: 0, occ: 4, lik: 0, iss: [2, 3], fb: "Government school smart classrooms appreciated." },
    { surv: "usr-surv-3", dist: "dist-jal", ac: "ac-jal-c", area: "area-jal-1", vw: "Jamsher Khas", lat: 31.283, lng: 75.624, acc: 15, mins: -140, party: 1, age: 2, gen: 1, occ: 0, lik: 1, iss: [1, 0], fb: "Youth migration and local jobs are top concerns." },
    { surv: "usr-surv-3", dist: "dist-jal", ac: "ac-jal-c", area: "area-jal-1", vw: "Jamsher Khas", lat: 31.3245, lng: 75.5762, acc: 22, mins: -30, party: 4, age: 1, gen: 1, occ: 5, lik: 1, iss: [0, 5], fb: "Recorded outside assigned Jamsher Khas zone." },
    { surv: "usr-surv-3", dist: "dist-jal", ac: "ac-jal-c", area: "area-jal-1", vw: "Jamsher Khas", lat: 31.3246, lng: 75.5763, acc: 20, mins: -29.5, party: 5, age: 2, gen: 0, occ: 4, lik: 2, iss: [6], fb: "Submitted 30 seconds after previous record." },

    { surv: "usr-surv-4", dist: "dist-pat", ac: "ac-pat-u", area: "area-pat-1", vw: "Ward 21 (Model Town)", lat: 30.340, lng: 76.387, acc: 11, mins: -320, party: 1, age: 2, gen: 0, occ: 2, lik: 0, iss: [2, 3, 6], fb: "Clean drinking water supply pressure." },
    { surv: "usr-surv-4", dist: "dist-pat", ac: "ac-pat-u", area: "area-pat-1", vw: "Ward 21 (Model Town)", lat: 30.338, lng: 76.385, acc: 13, mins: -290, party: 0, age: 0, gen: 1, occ: 3, lik: 1, iss: [0, 2], fb: "More govt recruitment transparency." },
    { surv: "usr-surv-4", dist: "dist-pat", ac: "ac-pat-u", area: "area-pat-1", vw: "Ward 21 (Model Town)", lat: 30.341, lng: 76.389, acc: 12, mins: -260, party: 3, age: 4, gen: 1, occ: 1, lik: 0, iss: [5, 4], fb: "Better parking near market." },
    { surv: "usr-surv-4", dist: "dist-pat", ac: "ac-pat-u", area: "area-pat-1", vw: "Ward 21 (Model Town)", lat: 30.339, lng: 76.388, acc: 10, mins: -230, party: 5, age: 1, gen: 2, occ: 2, lik: 2, iss: [3, 5], fb: "Undecided until manifestos are released." },
  ];

  const lastBySurveyor = new Map<string, { lat: number; lng: number; collectedAt: string }>();

  for (let idx = 0; idx < sampleDefs.length; idx++) {
    const s = sampleDefs[idx];
    const collectedAt = iso(s.mins);
    const poly = areaPolygons.get(s.area)!;
    const prev = lastBySurveyor.get(s.surv) || null;
    const ver = evaluateSurveyVerification({
      point: { lat: s.lat, lng: s.lng },
      accuracyMeters: s.acc,
      polygon: poly,
      previousSurvey: prev,
      collectedAt,
    });
    lastBySurveyor.set(s.surv, { lat: s.lat, lng: s.lng, collectedAt });

    const uid = `PB-2026-${String(idx + 1001)}`;
    await db.run(
      `INSERT OR IGNORE INTO surveys (
        id, survey_uid, campaign_id, surveyor_id, district_id, constituency_id, survey_area_id,
        village_or_ward, age_range, gender, occupation, education_level, household_band,
        voting_likelihood, preferred_party, previous_party, local_issues_json, feedback_encrypted,
        surveyor_consent, respondent_consent, consent_timestamp,
        gps_lat_encrypted, gps_lng_encrypted, gps_accuracy_meters, distance_to_zone_meters,
        verification_status, verification_flags_json, is_anonymized, collected_at, synced_at, gps_expires_at
      ) VALUES (?, ?, 'camp-pb-2026', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      `srv-${idx + 1}`,
      uid,
      s.surv,
      s.dist,
      s.ac,
      s.area,
      s.vw,
      ages[s.age],
      genders[s.gen],
      occupations[s.occ],
      idx % 2 === 0 ? "Graduate / Post-Graduate" : "Secondary / Senior Secondary",
      idx % 3 === 0 ? "4-5 members" : "2-3 members",
      likelihoods[s.lik],
      parties[s.party],
      idx % 2 === 0 ? parties[(s.party + 1) % parties.length] : "Prefer not to say",
      JSON.stringify(s.iss.map((i) => issuePool[i])),
      encryptText(s.fb),
      collectedAt,
      encryptText(String(s.lat)),
      encryptText(String(s.lng)),
      s.acc,
      ver.distanceToZoneMeters,
      ver.status,
      JSON.stringify(ver.flags),
      collectedAt,
      iso(s.mins + 1),
      expiresIso(30)
    );
  }

  const audits: Array<[string, string, string, string, string, Record<string, unknown>, string]> = [
    ["usr-admin-1", "ADMIN", "CAMPAIGN_ACTIVATED", "campaign", "camp-pb-2026", { code: "PB-CIVIC-2026-Q4" }, iso(-360)],
    ["usr-surv-1", "SURVEYOR", "FIELDWORK_STARTED", "survey_area", "area-asr-1", { consent: true }, iso(-250)],
    ["usr-surv-3", "SURVEYOR", "LOCATION_PING_FLAGGED", "survey_area", "area-jal-1", { distanceMeters: 4150 }, iso(-28)],
    ["usr-admin-1", "ADMIN", "RETENTION_POLICY_REVIEWED", "retention_policies", "1", { gpsRetentionDays: 30 }, iso(-15)],
  ];
  for (const a of audits) {
    await db.run(
      `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', ?)`,
      a[0],
      a[1],
      a[2],
      a[3],
      a[4],
      JSON.stringify(a[5]),
      a[6]
    );
  }
}

export async function ensurePunjabGeography(db: AppDb) {
  for (const d of PUNJAB_DISTRICTS) {
    await db.run(
      `INSERT OR IGNORE INTO districts (id, code, name_en, name_pa, name_hi) VALUES (?, ?, ?, ?, ?)`,
      d.id,
      d.code,
      d.name_en,
      d.name_pa,
      d.name_hi
    );
  }

  for (const c of PUNJAB_117_CONSTITUENCIES) {
    const id = c.id || `ac-${String(c.ac_number).padStart(3, "0")}`;
    await db.run(
      `INSERT OR IGNORE INTO constituencies (id, district_id, ac_number, name_en, name_pa, name_hi)
       VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      c.district_id,
      c.ac_number,
      c.name_en,
      c.name_en,
      c.name_en
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  await db.run(
    `INSERT OR IGNORE INTO campaigns (id, code, title_en, title_pa, title_hi, description, election_type, status, start_date, end_date, questionnaire_json)
     VALUES (?, ?, ?, ?, ?, ?, 'VIDHAN_SABHA', 'ACTIVE', ?, '2027-03-31', ?)`,
    "camp-pb-vs-2027",
    "PB-VS-117-2027",
    "Punjab Legislative Assembly (Vidhan Sabha) Election Study (Demo)",
    "ਪੰਜਾਬ ਵਿਧਾਨ ਸਭਾ ਚੋਣ ਖੋਜ ਅਧਿਐਨ (ਡੈਮੋ)",
    "पंजाब विधानसभा चुनाव अनुसंधान अध्ययन (डेमो)",
    "Independent research across all 117 Punjab Vidhan Sabha Assembly Constituencies. Sample demonstration data only.",
    today,
    JSON.stringify({ version: "2027.1", scope: "117_AC" })
  );

  const rpCount = await db.get<{ cnt: number | string }>(
    "SELECT COUNT(*) as cnt FROM route_points"
  );
  if (Number(rpCount?.cnt ?? 0) === 0) {
    const now = Date.now();
    const isoAt = (offsetMins: number) => new Date(now + offsetMins * 60000).toISOString();
    const expAt = new Date(now + 30 * 86400000).toISOString();

    const demoRoutes: Array<{
      surv: string;
      asgn: string;
      area: string;
      pts: Array<[number, number, number, number, number, number]>;
    }> = [
      {
        surv: "usr-surv-1",
        asgn: "asgn-1",
        area: "area-asr-1",
        pts: [
          [31.6485, 74.8920, 12, 1.1, 1, -245],
          [31.6502, 74.8941, 10, 1.3, 1, -225],
          [31.6520, 74.8960, 11, 1.2, 1, -205],
          [31.6538, 74.8985, 14, 0.9, 1, -180],
          [31.6552, 74.9001, 10, 1.4, 1, -150],
          [31.6542, 74.8982, 12, 0.4, 1, -120],
        ],
      },
      {
        surv: "usr-surv-2",
        asgn: "asgn-2",
        area: "area-ldh-1",
        pts: [
          [30.8885, 75.8170, 15, 1.2, 1, -230],
          [30.8904, 75.8195, 13, 1.5, 1, -200],
          [30.8925, 75.8218, 11, 1.1, 1, -170],
          [30.8948, 75.8239, 14, 1.0, 1, -140],
          [30.8938, 75.8211, 16, 0.6, 1, -105],
        ],
      },
      {
        surv: "usr-surv-3",
        asgn: "asgn-3",
        area: "area-jal-1",
        pts: [
          [31.2795, 75.6195, 18, 1.3, 1, -205],
          [31.2815, 75.6225, 16, 1.4, 1, -175],
          [31.2835, 75.6248, 15, 2.1, 1, -145],
          [31.3010, 75.6020, 20, 8.4, 0, -90],
          [31.3245, 75.5762, 22, 1.1, 0, -30],
        ],
      },
    ];

    for (let rIdx = 0; rIdx < demoRoutes.length; rIdx++) {
      const r = demoRoutes[rIdx];
      for (let pIdx = 0; pIdx < r.pts.length; pIdx++) {
        const p = r.pts[pIdx];
        const ts = isoAt(p[5]);
        await db.run(
          `INSERT OR IGNORE INTO route_points (
            id, point_uid, surveyor_id, assignment_id, survey_area_id,
            latitude, longitude, accuracy_meters, speed_mps, inside_assigned_zone,
            recorded_at, synced_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          `rp-demo-${rIdx + 1}-${pIdx + 1}`,
          `RP-DEMO-${rIdx + 1}-${pIdx + 1}`,
          r.surv,
          r.asgn,
          r.area,
          p[0],
          p[1],
          p[2],
          p[3],
          p[4],
          ts,
          ts,
          expAt
        );
      }
    }
  }

  const tktCount = await db.get<{ cnt: number | string }>(
    "SELECT COUNT(*) as cnt FROM support_tickets"
  );
  if (Number(tktCount?.cnt ?? 0) === 0) {
    const nowIso = new Date().toISOString();
    await db.run(
      `INSERT OR IGNORE INTO support_tickets (
        id, ticket_uid, surveyor_id, survey_area_id, category, subject, description, status, admin_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      "tkt-demo-1",
      "TKT-10421",
      "usr-surv-2",
      "area-ldh-1",
      "GPS_SIGNAL",
      "Weak indoor GPS accuracy near Sarabha Nagar market",
      "One survey flagged LOW_ACCURACY (±145m) inside covered market lane.",
      "IN_REVIEW",
      "Supervisor notified; outdoor verification recommended.",
      nowIso,
      nowIso
    );
    await db.run(
      `INSERT OR IGNORE INTO support_tickets (
        id, ticket_uid, surveyor_id, survey_area_id, category, subject, description, status, admin_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      "tkt-demo-2",
      "TKT-10422",
      "usr-surv-3",
      "area-jal-1",
      "ZONE_BOUNDARY",
      "Road diversion outside Jamsher Khas boundary",
      "Temporary route detour moved 2 pings outside the northern boundary.",
      "OPEN",
      null,
      nowIso,
      nowIso
    );
  }
}

export function writeAuditLog(params: {
  actorId: string | null;
  actorRole: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}) {
  getDb()
    .then((db) =>
      db.run(
        `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params.actorId,
        params.actorRole,
        params.action,
        params.targetType || null,
        params.targetId || null,
        JSON.stringify(params.details || {}),
        params.ipAddress || "127.0.0.1",
        new Date().toISOString()
      )
    )
    .catch((err) => console.error("Audit log error:", err));
}
