-- ============================================================================
-- Punjab Civic & Election Survey Research Platform
-- Production PostgreSQL 16 + PostGIS Schema
-- Independent Survey Research Only — Not an Official Election Portal
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Roles & Users
CREATE TYPE user_role AS ENUM ('ADMIN', 'SUPERVISOR', 'SURVEYOR');
CREATE TYPE work_status AS ENUM ('OFF_DUTY', 'ACTIVE', 'PAUSED');
CREATE TYPE verification_status AS ENUM ('VERIFIED', 'OUTSIDE_ZONE', 'LOW_ACCURACY', 'SUSPICIOUS_PATTERN', 'PENDING_REVIEW');

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_code VARCHAR(32) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    role user_role NOT NULL DEFAULT 'SURVEYOR',
    preferred_lang VARCHAR(5) NOT NULL DEFAULT 'en',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    work_status work_status NOT NULL DEFAULT 'OFF_DUTY',
    last_seen_at TIMESTAMPTZ,
    failed_login_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Geographic Hierarchy (Punjab Districts -> Constituencies -> Survey Areas)
CREATE TABLE districts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(16) UNIQUE NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    name_pa VARCHAR(120) NOT NULL,
    name_hi VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE constituencies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    district_id UUID NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
    ac_number INT UNIQUE NOT NULL,
    name_en VARCHAR(150) NOT NULL,
    name_pa VARCHAR(150) NOT NULL,
    name_hi VARCHAR(150) NOT NULL,
    boundary GEOGRAPHY(POLYGON, 4326),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE survey_areas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    constituency_id UUID NOT NULL REFERENCES constituencies(id) ON DELETE CASCADE,
    code VARCHAR(32) UNIQUE NOT NULL,
    name_en VARCHAR(150) NOT NULL,
    name_pa VARCHAR(150) NOT NULL,
    name_hi VARCHAR(150) NOT NULL,
    village_or_ward VARCHAR(150) NOT NULL,
    area_type VARCHAR(20) NOT NULL CHECK (area_type IN ('URBAN_WARD', 'RURAL_VILLAGE')),
    boundary GEOGRAPHY(POLYGON, 4326) NOT NULL,
    center_lat DOUBLE PRECISION NOT NULL,
    center_lng DOUBLE PRECISION NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_constituencies_boundary ON constituencies USING GIST (boundary);
CREATE INDEX idx_survey_areas_boundary ON survey_areas USING GIST (boundary);

-- 3. Campaigns & Questionnaires
CREATE TABLE campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) UNIQUE NOT NULL,
    title_en VARCHAR(200) NOT NULL,
    title_pa VARCHAR(200) NOT NULL,
    title_hi VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    questionnaire_schema JSONB NOT NULL,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Surveyor Daily Area Assignments
CREATE TABLE surveyor_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    surveyor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    survey_area_id UUID NOT NULL REFERENCES survey_areas(id) ON DELETE CASCADE,
    assigned_date DATE NOT NULL DEFAULT CURRENT_DATE,
    target_surveys INT NOT NULL DEFAULT 20,
    status VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (surveyor_id, campaign_id, survey_area_id, assigned_date)
);

-- 5. Live Surveyor Location Pings (Only while fieldwork_active = TRUE, subject to retention)
CREATE TABLE surveyor_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    surveyor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    survey_area_id UUID REFERENCES survey_areas(id),
    location GEOGRAPHY(POINT, 4326) NOT NULL,
    accuracy_meters REAL NOT NULL,
    inside_assigned_zone BOOLEAN NOT NULL,
    distance_to_zone_meters REAL NOT NULL DEFAULT 0,
    fieldwork_active BOOLEAN NOT NULL DEFAULT TRUE,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX idx_surveyor_locations_geo ON surveyor_locations USING GIST (location);
CREATE INDEX idx_surveyor_locations_surveyor_time ON surveyor_locations (surveyor_id, recorded_at DESC);

-- 5b. Surveyor Route-Tracking Breadcrumb Path (Consent-gated during active task/work hours)
CREATE TABLE surveyor_route_points (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    point_uid VARCHAR(80) UNIQUE NOT NULL,
    surveyor_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assignment_id UUID REFERENCES surveyor_assignments(id) ON DELETE SET NULL,
    survey_area_id UUID REFERENCES survey_areas(id) ON DELETE SET NULL,
    location GEOGRAPHY(POINT, 4326) NOT NULL,
    accuracy_meters REAL,
    speed_mps REAL,
    inside_assigned_zone BOOLEAN NOT NULL DEFAULT TRUE,
    recorded_at TIMESTAMPTZ NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX idx_route_points_geo ON surveyor_route_points USING GIST (location);
CREATE INDEX idx_route_points_surveyor_task ON surveyor_route_points (surveyor_id, assignment_id, recorded_at ASC);

-- 6. Survey Responses (Minimal PII, Encrypted Free-Text & Precise GPS, Consent-Gated)
CREATE TABLE surveys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    survey_uid VARCHAR(64) UNIQUE NOT NULL,
    campaign_id UUID NOT NULL REFERENCES campaigns(id),
    surveyor_id UUID NOT NULL REFERENCES users(id),
    district_id UUID NOT NULL REFERENCES districts(id),
    constituency_id UUID NOT NULL REFERENCES constituencies(id),
    survey_area_id UUID NOT NULL REFERENCES survey_areas(id),
    village_or_ward VARCHAR(150) NOT NULL,

    -- Respondent non-identifying demographic bands
    age_range VARCHAR(20) NOT NULL,
    gender VARCHAR(30) NOT NULL,
    occupation VARCHAR(60) NOT NULL,
    education_level VARCHAR(60),
    household_band VARCHAR(30),

    -- Opinion & preference fields (demo/research only)
    voting_likelihood VARCHAR(40) NOT NULL,
    preferred_party VARCHAR(80) NOT NULL,
    previous_party VARCHAR(80),
    local_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
    feedback_encrypted BYTEA, -- AES-256 encrypted free-text feedback

    -- Mandatory Consent
    surveyor_consent BOOLEAN NOT NULL CHECK (surveyor_consent = TRUE),
    respondent_consent BOOLEAN NOT NULL CHECK (respondent_consent = TRUE),
    consent_timestamp TIMESTAMPTZ NOT NULL,

    -- Geospatial Verification (Precise GPS restricted to ADMIN & auto-purged after retention)
    gps_point GEOGRAPHY(POINT, 4326),
    gps_lat_encrypted BYTEA,
    gps_lng_encrypted BYTEA,
    gps_accuracy_meters REAL,
    distance_to_zone_meters REAL,
    verification_status verification_status NOT NULL DEFAULT 'PENDING_REVIEW',
    verification_flags JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Lifecycle & Retention
    is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,
    collected_at TIMESTAMPTZ NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    gps_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX idx_surveys_geo ON surveys USING GIST (gps_point);
CREATE INDEX idx_surveys_campaign_district ON surveys (campaign_id, district_id, constituency_id);
CREATE INDEX idx_surveys_verification ON surveys (verification_status, collected_at DESC);

-- 7. Data Retention & Privacy Policy Configuration
CREATE TABLE retention_policies (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    gps_retention_days INT NOT NULL DEFAULT 30 CHECK (gps_retention_days BETWEEN 1 AND 365),
    survey_retention_days INT NOT NULL DEFAULT 365 CHECK (survey_retention_days BETWEEN 30 AND 1825),
    auto_anonymize_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_purge_at TIMESTAMPTZ,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Immutable Audit Logs
CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id UUID REFERENCES users(id),
    actor_role VARCHAR(20),
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(60),
    target_id VARCHAR(120),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);

-- 9. PostGIS Verification Function: Check if survey point is inside assigned area
CREATE OR REPLACE FUNCTION verify_survey_location(
    p_area_id UUID,
    p_lat DOUBLE PRECISION,
    p_lng DOUBLE PRECISION
)
RETURNS TABLE (
    inside_zone BOOLEAN,
    distance_meters DOUBLE PRECISION
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        ST_Covers(sa.boundary, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography) AS inside_zone,
        ST_Distance(sa.boundary, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography) AS distance_meters
    FROM survey_areas sa
    WHERE sa.id = p_area_id;
END;
$$ LANGUAGE plpgsql STABLE;
