"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck, Trash2, MapPin } from "lucide-react";
import { PortalHeader } from "@/components/PortalHeader";
import { Lang, t } from "@/lib/i18n";

export default function PrivacyCharterPage() {
  const [lang, setLang] = useState<Lang>("en");

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalHeader lang={lang} onLangChange={setLang} />

      <main className="mx-auto max-w-4xl px-4 py-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Portal
        </Link>

        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <h1 className="text-2xl font-bold text-slate-900">
            {t(lang, "privacyLink")}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Independent Civic & Voter-Opinion Research Compliance Framework (Punjab, India)
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                1. Non-Coercion & Research Mandate
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                This platform exists solely for independent statistical and civic research. It
                must never be used for voter intimidation, coercion, micro-targeting, or
                influencing individual voters. Sample demo datasets do not represent official
                election predictions or results.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Lock className="h-4 w-4 text-blue-800" />
                2. Data Minimization & Encryption
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Respondent names, phone numbers, Aadhaar/EPIC numbers, and exact home addresses
                are never requested. Only broad demographic bands (age range, gender, occupation)
                are recorded. Free-text feedback and precise GPS coordinates are AES-256-GCM
                encrypted at rest and transmitted over TLS.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MapPin className="h-4 w-4 text-amber-700" />
                3. Working-Hours GPS & RBAC
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Surveyors control location sharing via an explicit Start/Stop Fieldwork toggle.
                No background tracking occurs outside active duty. Surveyors only see their own
                assigned zone polygon and inside/outside status—never other surveyors&apos;
                locations. Precise coordinates are restricted to authorized Administrators.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Trash2 className="h-4 w-4 text-rose-700" />
                4. Retention, Anonymization & Deletion
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Precise GPS coordinates are retained only for fieldwork verification (default: 30
                days) and purged automatically or on-demand via the Admin Retention console.
                Administrators can anonymize or permanently delete individual records with full
                audit trail logging.
              </p>
            </div>
          </div>

          <section className="mt-6 rounded-xl border border-blue-200 bg-blue-50/60 p-5">
            <h2 className="text-sm font-bold text-blue-950">
              Standard Informed Consent Script ({lang.toUpperCase()})
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-blue-900">
              {t(lang, "respondentConsentText")}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-blue-900">
              {t(lang, "surveyorConsentText")}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
