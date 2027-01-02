import React, {useState} from 'react';
import {Mail, MessageCircle, Phone, ShieldCheck, X} from 'lucide-react';
import {HousingSociety} from '../types/realestate';
import {SocietyLogo} from './SocietyLogo';

const OFFICIAL_WHATSAPP_URL = 'https://wa.me/923008006322';

export const HelpContactSection: React.FC<{
  societies: HousingSociety[];
  onBackToMarketplace: () => void;
}> = ({societies, onBackToMarketplace}) => {
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  return (
    <section className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-8 pb-8 md:pb-16 space-y-6 overflow-x-hidden">
      <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4 sm:p-8 space-y-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#111111]">
              GREEN PROPERTIES — Agency Escrow & Verification Desk
            </h1>
            <p className="text-sm text-[#5A6558] mt-1">
              Official support for greenproperties.pk buyers, sellers, and overseas Pakistani investors.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToMarketplace}
            className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A]"
          >
            Back to Marketplace
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1F3B08]">
                <Phone className="w-4 h-4 text-[#6BB11E]" />
                Official Agency Helpline
              </div>
              <div className="text-base font-extrabold font-mono text-[#111111]">
                +92 300 8006322
              </div>
              <p className="text-xs text-[#5A6558]">
                Direct escrow & NDC verification desk (Mon–Sat, 9:00 AM – 8:00 PM PKT)
              </p>
            </div>
            <a
              href={OFFICIAL_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#1EBE5D] text-white text-xs font-bold transition-colors w-full"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp +923008006322
            </a>
          </div>

          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1F3B08]">
              <Mail className="w-4 h-4 text-[#6BB11E]" />
              Official Email Desk
            </div>
            <div className="text-sm font-bold font-mono text-[#111111] break-all">
              greenproperties800@gmail.com
            </div>
            <p className="text-xs text-[#5A6558]">
              Listing audits, society onboarding, and corporate portfolio inquiries
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1F3B08]">
                <ShieldCheck className="w-4 h-4 text-[#6BB11E]" />
                Privacy & Escrow Protection
              </div>
              <p className="text-xs text-[#5A6558] leading-relaxed">
                Seller identities and mobile numbers are never published. All viewings, token receipts, and transfer files are coordinated by our assigned society directors.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-[#1F3B08]/25 bg-white hover:bg-[#1F3B08] hover:text-white text-[#1F3B08] text-xs font-bold transition-colors w-full"
            >
              <ShieldCheck className="w-4 h-4" />
              Read Privacy Policy
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-[#1F3B08]/10">
          <h2 className="text-sm font-bold text-[#111111] mb-3">
            Assigned Society Directors & Verification Offices
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {societies.map((soc) => (
              <div
                key={soc.id}
                className="p-3.5 rounded-xl border border-[#1F3B08]/12 flex items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-[#111111] flex items-center gap-2">
                    <SocietyLogo
                      societyId={soc.id}
                      societyName={soc.name}
                      logoUrl={soc.logoUrl}
                      size="sm"
                    />
                    <span>{soc.name} ({soc.city})</span>
                  </div>
                  <div className="text-[#5A6558]">
                    {soc.agentName} · {soc.agentDesignation}
                  </div>
                  <div className="text-[11px] text-[#5A6558]">{soc.transferOffice}</div>
                </div>
                <span className="font-mono font-bold text-[#1F3B08] whitespace-nowrap">
                  {soc.agentPhone}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showPrivacyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-policy-title"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#6BB11E]" />
                <div>
                  <h2 id="privacy-policy-title" className="text-base font-bold leading-tight">
                    GREEN PROPERTIES — Privacy Policy
                  </h2>
                  <p className="text-[11px] text-white/75">
                    greenproperties.pk · Effective Date: December 14, 2026
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="p-1 text-white/80 hover:text-white"
                aria-label="Close privacy policy"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs text-[#374135] leading-relaxed">
              <p className="text-[#111111] font-medium">
                GREEN PROPERTIES (<span className="font-mono">greenproperties.pk</span>) operates an agency-escrow real estate marketplace in Pakistan. This Privacy Policy explains how we collect, verify, protect, and process personal and property data in alignment with applicable laws of the Islamic Republic of Pakistan and internationally recognized data protection frameworks.
              </p>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">1. Information We Collect</h3>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Identity &amp; Contact Details:</strong> Full name, mandatory <span className="font-mono">+92</span> mobile number, email address, and authentication credentials (via OTP, email/password, Google, or Facebook sign-in).
                  </li>
                  <li>
                    <strong>Property &amp; Escrow Records:</strong> Housing society, block, plot/unit details, dimensions, asking price, uploaded photographs, optional YouTube walkthrough URLs, Google Maps location pins, and private seller/client contact records.
                  </li>
                  <li>
                    <strong>Buyer &amp; Viewing Inquiries:</strong> Property interest submissions, token/transfer queries, and correspondence routed to our assigned society directors.
                  </li>
                  <li>
                    <strong>Technical &amp; Security Data:</strong> Session authentication tokens, local app preferences, and offline install cache necessary to keep your account secure.
                  </li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">2. 100% Agency-Escrow Confidentiality</h3>
                <p>
                  Seller and property-owner names, mobile numbers, and email addresses are stored in restricted escrow collections and are <strong>never</strong> published on public property cards. All viewings, price negotiations, token receipts, and file transfers are mediated exclusively by authorized GREEN PROPERTIES directors to prevent spam, broker harassment, and identity misuse.
                </p>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">3. Compliance with Pakistani Laws &amp; Real Estate Regulations</h3>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Prevention of Electronic Crimes Act, 2016 (PECA):</strong> We maintain role-based access controls and encrypted transport to safeguard user identity data against unauthorized access, interception, or misuse.
                  </li>
                  <li>
                    <strong>Housing Authority &amp; Transfer Verification:</strong> Information may be used to verify ownership eligibility, allotment letters, No Demand Certificates (NDC), and transfer records with relevant authorities (such as DHA, LDA, RDA, CDA, and approved housing societies) during an active transaction.
                  </li>
                  <li>
                    <strong>Anti-Fraud &amp; Legal Disclosure:</strong> We do not disclose private records to third parties except where required for transaction completion with your consent, or in response to a valid legal order from a Pakistani court or competent law enforcement/regulatory body.
                  </li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">4. Alignment with International Privacy Standards (GDPR, CCPA &amp; Global Frameworks)</h3>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Lawfulness, Purpose Limitation &amp; Data Minimization:</strong> Consistent with EU GDPR and OECD Privacy Guidelines, we collect only data strictly needed to verify listings, prevent real estate fraud, and facilitate supervised buyer-seller transactions.
                  </li>
                  <li>
                    <strong>Strict No-Sale Policy:</strong> Consistent with global consumer privacy laws (including CCPA/CPRA principles), GREEN PROPERTIES <strong>never sells, rents, or trades</strong> your phone number, email, or property records to data brokers or third-party advertisers.
                  </li>
                  <li>
                    <strong>Cross-Border Protection for Overseas Pakistanis:</strong> Cloud authentication, database storage, and media hosting are powered by Google Firebase infrastructure with encrypted HTTPS/TLS transit and strict server-side security rules.
                  </li>
                </ul>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">5. Third-Party Links &amp; External Platforms</h3>
                <p>
                  Listings and support sections may include links to Google Maps pins, user-submitted YouTube walkthrough videos, WhatsApp support (<span className="font-mono">+92 300 8006322</span>), or OAuth providers (Google/Facebook). Those external services operate under their own respective privacy policies.
                </p>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">6. Data Retention &amp; Eligibility (18+)</h3>
                <p>
                  We retain account and transaction records only as long as your account or listing remains active, or as reasonably necessary for legal, tax, and property dispute audit requirements in Pakistan. Our marketplace is intended solely for individuals aged <strong>18 years or older</strong> legally eligible to enter property agreements.
                </p>
              </div>

              <div>
                <h3 className="font-bold text-[#111111] mb-1">7. Your Privacy Rights &amp; Grievance Contact</h3>
                <p>
                  Subject to legal and active-escrow verification requirements, you have the right to request access to your personal records, correction of inaccurate details, removal of unpublished/sold listing media, or deletion of your account. To exercise these rights or report a privacy concern, contact our Data &amp; Compliance Officer:
                </p>
                <div className="mt-2 p-3 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 text-[#111111] space-y-0.5">
                  <div>
                    <strong>Email:</strong> <span className="font-mono">greenproperties800@gmail.com</span>
                  </div>
                  <div>
                    <strong>Official Helpline / WhatsApp:</strong> <span className="font-mono">+92 300 8006322</span>
                  </div>
                  <div>
                    <strong>Platform:</strong> <span className="font-mono">https://greenproperties.pk</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="px-6 py-3 bg-[#F5F7F4] border-t border-[#1F3B08]/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="px-4 py-2 rounded-lg bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
