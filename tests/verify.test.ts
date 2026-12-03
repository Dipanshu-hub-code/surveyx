import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  decryptText,
  encryptText,
  hashPassword,
  signSessionToken,
  validatePasswordStrength,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/crypto.ts";
import {
  distanceToPolygonMeters,
  evaluateSurveyVerification,
  type GeoPolygon,
  haversineDistanceMeters,
  isPointInPolygon,
} from "../src/lib/geo.ts";
import {
  PUNJAB_117_CONSTITUENCIES,
  PUNJAB_DISTRICTS,
} from "../src/lib/punjab-constituencies.ts";

test("AES-256-GCM encryption and scrypt password verification", () => {
  const secret = "31.6535, 74.8975";
  const enc = encryptText(secret);
  assert.notEqual(enc, secret);
  assert.equal(decryptText(enc), secret);

  const hash = hashPassword("Admin@Punjab2026!");
  assert.equal(verifyPassword("Admin@Punjab2026!", hash), true);
  assert.equal(verifyPassword("WrongPassword1!", hash), false);

  assert.ok(validatePasswordStrength("weak") !== null);
  assert.equal(validatePasswordStrength("Strong@Punjab2026!"), null);

  const token = signSessionToken(
    {
      userId: "usr-admin-1",
      role: "ADMIN",
      email: "admin@punjabsurvey.org",
      fullName: "Admin",
      employeeCode: "PB-ADM-001",
    },
    3600
  );
  const verified = verifySessionToken(token);
  assert.equal(verified?.userId, "usr-admin-1");
  assert.equal(verifySessionToken(token + "tamper"), null);
});

test("Geospatial zone verification and suspicious pattern detection", () => {
  const poly: GeoPolygon = {
    type: "Polygon",
    coordinates: [
      [
        [74.87, 31.63],
        [74.92, 31.63],
        [74.92, 31.67],
        [74.87, 31.67],
        [74.87, 31.63],
      ],
    ],
  };

  assert.equal(isPointInPolygon({ lat: 31.65, lng: 74.89 }, poly), true);
  assert.equal(isPointInPolygon({ lat: 31.7, lng: 74.95 }, poly), false);
  assert.ok(distanceToPolygonMeters({ lat: 31.7, lng: 74.95 }, poly) > 1000);

  const okRes = evaluateSurveyVerification({
    point: { lat: 31.65, lng: 74.89 },
    accuracyMeters: 12,
    polygon: poly,
    collectedAt: "2026-11-27T10:00:00Z",
  });
  assert.equal(okRes.status, "VERIFIED");

  const outsideRes = evaluateSurveyVerification({
    point: { lat: 31.7, lng: 74.95 },
    accuracyMeters: 15,
    polygon: poly,
    collectedAt: "2026-11-27T10:05:00Z",
  });
  assert.equal(outsideRes.status, "OUTSIDE_ZONE");

  const lowAccRes = evaluateSurveyVerification({
    point: { lat: 31.65, lng: 74.89 },
    accuracyMeters: 180,
    polygon: poly,
    collectedAt: "2026-11-27T10:10:00Z",
  });
  assert.equal(lowAccRes.status, "LOW_ACCURACY");

  const rapidRes = evaluateSurveyVerification({
    point: { lat: 31.65, lng: 74.89 },
    accuracyMeters: 10,
    polygon: poly,
    previousSurvey: { lat: 31.65, lng: 74.89, collectedAt: "2026-11-27T10:10:00Z" },
    collectedAt: "2026-11-27T10:10:25Z",
  });
  assert.equal(rapidRes.status, "SUSPICIOUS_PATTERN");
});

test("Official Survey of India boundary GeoJSON includes J&K and Ladakh", () => {
  const geoPath = path.resolve(process.cwd(), "src/lib/geo-india-boundary.json");
  const geo = JSON.parse(fs.readFileSync(geoPath, "utf8")) as {
    type: string;
    features: Array<{ geometry: { coordinates: unknown } }>;
  };
  assert.equal(geo.type, "FeatureCollection");
  assert.ok(geo.features.length >= 1);

  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  function walk(node: unknown) {
    if (Array.isArray(node) && typeof node[0] === "number" && typeof node[1] === "number") {
      if (node[1] < minLat) minLat = node[1];
      if (node[1] > maxLat) maxLat = node[1];
      if (node[0] < minLng) minLng = node[0];
      if (node[0] > maxLng) maxLng = node[0];
    } else if (Array.isArray(node)) {
      node.forEach(walk);
    }
  }
  geo.features.forEach((f) => walk(f.geometry.coordinates));

  // Verify full India extent including J&K (up to ~37.07°N) and Arunachal Pradesh (~97.4°E)
  assert.ok(maxLat > 36.8, `Expected maxLat > 36.8 for J&K/Gilgit-Baltistan, got ${maxLat}`);
  assert.ok(minLat < 7.0, `Expected minLat < 7.0, got ${minLat}`);
  assert.ok(minLng < 68.5, `Expected minLng < 68.5, got ${minLng}`);
  assert.ok(maxLng > 97.0, `Expected maxLng > 97.0, got ${maxLng}`);
});

test("All 23 Punjab districts and 117 Vidhan Sabha constituencies are defined", () => {
  assert.equal(PUNJAB_DISTRICTS.length, 23);
  assert.equal(PUNJAB_117_CONSTITUENCIES.length, 117);
  const acNums = new Set(PUNJAB_117_CONSTITUENCIES.map((c) => c.ac_number));
  assert.equal(acNums.size, 117);
  assert.equal(Math.min(...acNums), 1);
  assert.equal(Math.max(...acNums), 117);
});

test("Route polyline distance calculation sums ordered GPS points accurately", () => {
  const pts = [
    { lat: 31.6485, lng: 74.892 },
    { lat: 31.6502, lng: 74.8941 },
    { lat: 31.652, lng: 74.896 },
  ];
  let totalMeters = 0;
  for (let i = 1; i < pts.length; i++) {
    totalMeters += haversineDistanceMeters(pts[i - 1], pts[i]);
  }
  assert.ok(totalMeters > 450 && totalMeters < 700, `Unexpected route distance: ${totalMeters}`);
});
