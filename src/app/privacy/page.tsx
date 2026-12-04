"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck, Trash2, MapPin } from "lucide-react";
import { PortalHeader } from "@/components/PortalHeader";
import { Lang, t } from "@/lib/i18n";

const PRIVACY_COPY: Record<
  Lang,
  {
    back: string;
    subtitle: string;
    c1Title: string;
    c1Body: string;
    c2Title: string;
    c2Body: string;
    c3Title: string;
    c3Body: string;
    c4Title: string;
    c4Body: string;
    consentHeader: string;
  }
> = {
  en: {
    back: "Back to Portal",
    subtitle: "Independent Civic & Voter-Opinion Research Compliance Framework (Punjab, India)",
    c1Title: "1. Non-Coercion & Research Mandate",
    c1Body:
      "This platform exists solely for independent statistical and civic research. It must never be used for voter intimidation, coercion, micro-targeting, or influencing individual voters. Sample demo datasets do not represent official election predictions or results.",
    c2Title: "2. Data Minimization & Encryption",
    c2Body:
      "Respondent names, phone numbers, Aadhaar/EPIC numbers, and exact home addresses are never requested. Only broad demographic bands (age range, gender, occupation) are recorded. Free-text feedback and precise GPS coordinates are AES-256-GCM encrypted at rest and transmitted over TLS.",
    c3Title: "3. Working-Hours GPS & RBAC",
    c3Body:
      "Surveyors control location sharing via an explicit Start/Stop Fieldwork toggle. No background tracking occurs outside active duty. Surveyors only see their own assigned zone polygon and inside/outside status—never other surveyors' locations. Precise coordinates are restricted to authorized Administrators.",
    c4Title: "4. Retention, Anonymization & Deletion",
    c4Body:
      "Precise GPS coordinates are retained only for fieldwork verification (default: 30 days) and purged automatically or on-demand via the Admin Retention console. Administrators can anonymize or permanently delete individual records with full audit trail logging.",
    consentHeader: "Standard Informed Consent Script (EN)",
  },
  pa: {
    back: "ਪੋਰਟਲ 'ਤੇ ਵਾਪਸ ਜਾਓ",
    subtitle: "ਸੁਤੰਤਰ ਨਾਗਰਿਕ ਅਤੇ ਵੋਟਰ-ਵਿਚਾਰ ਖੋਜ ਅਨੁਪਾਲਨ ਢਾਂਚਾ (ਪੰਜਾਬ, ਭਾਰਤ)",
    c1Title: "1. ਗੈਰ-ਦਬਾਅ ਅਤੇ ਖੋਜ ਆਦੇਸ਼",
    c1Body:
      "ਇਹ ਪਲੇਟਫਾਰਮ ਸਿਰਫ਼ ਸੁਤੰਤਰ ਅੰਕੜਾ ਅਤੇ ਨਾਗਰਿਕ ਖੋਜ ਲਈ ਹੈ। ਇਸਦੀ ਵਰਤੋਂ ਕਦੇ ਵੀ ਵੋਟਰਾਂ ਨੂੰ ਡਰਾਉਣ, ਦਬਾਅ ਪਾਉਣ ਜਾਂ ਪ੍ਰਭਾਵਿਤ ਕਰਨ ਲਈ ਨਹੀਂ ਕੀਤੀ ਜਾ ਸਕਦੀ। ਡੈਮੋ ਡੇਟਾ ਅਧਿਕਾਰਤ ਚੋਣ ਨਤੀਜੇ ਨਹੀਂ ਦਰਸਾਉਂਦਾ।",
    c2Title: "2. ਘੱਟੋ-ਘੱਟ ਡੇਟਾ ਅਤੇ ਏਨਕ੍ਰਿਪਸ਼ਨ",
    c2Body:
      "ਜਵਾਬਦੇਹਾਂ ਦੇ ਨਾਮ, ਫ਼ੋਨ ਨੰਬਰ, ਆਧਾਰ/ਵੋਟਰ ਕਾਰਡ ਨੰਬਰ ਜਾਂ ਘਰ ਦਾ ਪਤਾ ਕਦੇ ਨਹੀਂ ਲਿਆ ਜਾਂਦਾ। ਸਿਰਫ਼ ਉਮਰ ਵਰਗ, ਲਿੰਗ ਅਤੇ ਕਿੱਤਾ ਦਰਜ ਕੀਤਾ ਜਾਂਦਾ ਹੈ। ਸੁਝਾਅ ਅਤੇ GPS AES-256-GCM ਨਾਲ ਏਨਕ੍ਰਿਪਟ ਕੀਤੇ ਜਾਂਦੇ ਹਨ।",
    c3Title: "3. ਡਿਊਟੀ ਸਮੇਂ GPS ਅਤੇ RBAC",
    c3Body:
      "ਸਰਵੇਖਣਕਾਰ Start/Stop Fieldwork ਬਟਨ ਨਾਲ GPS ਸਾਂਝਾ ਕਰਨਾ ਕੰਟਰੋਲ ਕਰਦੇ ਹਨ। ਡਿਊਟੀ ਤੋਂ ਬਾਹਰ ਕੋਈ ਟਰੈਕਿੰਗ ਨਹੀਂ ਹੁੰਦੀ। ਸਰਵੇਖਣਕਾਰ ਸਿਰਫ਼ ਆਪਣਾ ਖੇਤਰ ਦੇਖ ਸਕਦੇ ਹਨ, ਹੋਰ ਸਰਵੇਖਣਕਾਰਾਂ ਦੀ ਲੋਕੇਸ਼ਨ ਨਹੀਂ।",
    c4Title: "4. ਡੇਟਾ ਰੱਖ-ਰਖਾਅ ਅਤੇ ਮਿਟਾਉਣਾ",
    c4Body:
      "ਸਹੀ GPS ਕੋਆਰਡੀਨੇਟ ਸਿਰਫ਼ ਫੀਲਡਵਰਕ ਤਸਦੀਕ ਲਈ (ਡਿਫਾਲਟ: 30 ਦਿਨ) ਰੱਖੇ ਜਾਂਦੇ ਹਨ ਅਤੇ ਐਡਮਿਨ ਕੰਸੋਲ ਰਾਹੀਂ ਮਿਟਾਏ ਜਾਂਦੇ ਹਨ। ਐਡਮਿਨ ਰਿਕਾਰਡਾਂ ਨੂੰ ਗੁਮਨਾਮ ਜਾਂ ਪੱਕੇ ਤੌਰ 'ਤੇ ਮਿਟਾ ਸਕਦੇ ਹਨ।",
    consentHeader: "ਮਿਆਰੀ ਸੂਚਿਤ ਸਹਿਮਤੀ ਸਕ੍ਰਿਪਟ (ਪੰਜਾਬੀ)",
  },
  hi: {
    back: "पोर्टल पर वापस जाएं",
    subtitle: "स्वतंत्र नागरिक एवं मतदाता-विचार अनुसंधान अनुपालन ढांचा (पंजाब, भारत)",
    c1Title: "1. गैर-दबाव एवं अनुसंधान जनादेश",
    c1Body:
      "यह मंच केवल स्वतंत्र सांख्यिकीय और नागरिक अनुसंधान के लिए है। इसका उपयोग कभी भी मतदाताओं को डराने, दबाव डालने या प्रभावित करने के लिए नहीं किया जाना चाहिए। डेमो डेटा आधिकारिक चुनाव परिणाम नहीं दर्शाता है।",
    c2Title: "2. डेटा न्यूनीकरण एवं एन्क्रिप्शन",
    c2Body:
      "उत्तरदाताओं के नाम, फोन नंबर, आधार/EPIC नंबर या सटीक घर का पता कभी नहीं मांगा जाता है। केवल आयु वर्ग, लिंग और व्यवसाय दर्ज किए जाते हैं। सुझाव और सटीक GPS AES-256-GCM द्वारा एन्क्रिप्ट किए जाते हैं।",
    c3Title: "3. कार्य-घंटों के दौरान GPS एवं RBAC",
    c3Body:
      "सर्वेक्षक Start/Stop Fieldwork टॉगल से लोकेशन साझाकरण नियंत्रित करते हैं। ड्यूटी के बाहर कोई ट्रैकिंग नहीं होती। सर्वेक्षक केवल अपना निर्धारित क्षेत्र देखते हैं, अन्य सर्वेक्षकों की लोकेशन नहीं।",
    c4Title: "4. डेटा प्रतिधारण, गुमनामीकरण एवं विलोपन",
    c4Body:
      "सटीक GPS निर्देशांक केवल फील्डवर्क सत्यापन (डिफ़ॉल्ट: 30 दिन) के लिए रखे जाते हैं और एडमिन कंसोल से हटाए जाते हैं। एडमिन रिकॉर्ड को गुमनाम या स्थायी रूप से हटा सकते हैं।",
    consentHeader: "मानक सूचित सहमति स्क्रिप्ट (हिन्दी)",
  },
};

export default function PrivacyCharterPage() {
  const [lang, setLang] = useState<Lang>("en");
  const copy = PRIVACY_COPY[lang];

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalHeader lang={lang} onLangChange={setLang} />

      <main className="mx-auto max-w-4xl px-4 py-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {copy.back}
        </Link>

        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold text-slate-900">
            {t(lang, "privacyLink")}
          </h1>
          <p className="mt-2 text-sm text-slate-600">{copy.subtitle}</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                {copy.c1Title}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">{copy.c1Body}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Lock className="h-4 w-4 text-blue-800" />
                {copy.c2Title}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">{copy.c2Body}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MapPin className="h-4 w-4 text-amber-700" />
                {copy.c3Title}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">{copy.c3Body}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Trash2 className="h-4 w-4 text-rose-700" />
                {copy.c4Title}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">{copy.c4Body}</p>
            </div>
          </div>

          <section className="mt-6 rounded-xl border border-sky-200 bg-sky-50/60 p-5">
            <h2 className="text-sm font-bold text-slate-900">{copy.consentHeader}</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              {t(lang, "respondentConsentText")}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              {t(lang, "surveyorConsentText")}
            </p>
          </section>
        </div>
      </main>

      <footer className="mt-8 border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        Punjab Civic &amp; Election Research Portal &bull; Privacy &amp; Informed Consent Framework
      </footer>
    </div>
  );
}
