import assert from "node:assert/strict";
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
  isPointInPolygon,
} from "../src/lib/geo.ts";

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
