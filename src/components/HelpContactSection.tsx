import React from 'react';
import {Building2, Mail, Phone, ShieldCheck} from 'lucide-react';
import {HousingSociety} from '../types/realestate';

export const HelpContactSection: React.FC<{
  societies: HousingSociety[];
  onBackToMarketplace: () => void;
}> = ({societies, onBackToMarketplace}) => {
  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-28 space-y-6">
      <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-6 sm:p-8 space-y-5">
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
          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 space-y-1.5">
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

          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1F3B08]">
              <ShieldCheck className="w-4 h-4 text-[#6BB11E]" />
              100% Escrow Privacy Policy
            </div>
            <p className="text-xs text-[#5A6558] leading-relaxed">
              Seller identities and mobile numbers are never published. All viewings, token receipts, and transfer files are coordinated by our assigned society directors.
            </p>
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
                  <div className="font-bold text-[#111111] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#1F3B08]" />
                    {soc.name} ({soc.city})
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
    </section>
  );
};
