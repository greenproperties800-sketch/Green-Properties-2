import React, {useState} from 'react';
import {CheckCircle2, Lock, Phone, ShieldCheck, X} from 'lucide-react';
import {useAuth} from '../contexts/AuthContext';
import {formatPkrPrice} from '../lib/formatters';
import {submitBuyerLead} from '../services/marketplaceService';
import {HousingSociety, PropertyListing} from '../types/realestate';
import {SocietyLogo} from './SocietyLogo';

interface EscrowInterestModalProps {
  listing: PropertyListing | null;
  society?: HousingSociety;
  onClose: () => void;
  onRequireAuth: () => void;
}

export const EscrowInterestModal: React.FC<EscrowInterestModalProps> = ({
  listing,
  society,
  onClose,
  onRequireAuth,
}) => {
  const {firebaseUser, profile, getIdToken} = useAuth();
  const [message, setMessage] = useState(
    'I would like to schedule an agency-verified viewing and review NDC / transfer paperwork.'
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  if (!listing) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!firebaseUser || !profile?.phoneVerified) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    try {
      const leadId = `lead-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const listingSummary = `${listing.sizeLabel} ${listing.propertyType} · ${listing.blockName} (${formatPkrPrice(
        listing.pricePkr,
        listing.purpose
      )})`;
      const trimmedMessage =
        message.trim() || 'Interested in property viewing via GREEN Properties Escrow.';

      await submitBuyerLead({
        id: leadId,
        listingId: listing.id,
        listingSummary,
        societyId: listing.societyId,
        societyName: listing.societyName,
        buyerId: firebaseUser.uid,
        buyerName: profile.displayName,
        buyerPhone: profile.phoneNumber,
        message: trimmedMessage,
        pricePkr: listing.pricePkr,
      });

      // Immediately notify the dedicated housing society manager
      const token = await getIdToken();
      if (token) {
        void fetch('/api/leads/notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            id: leadId,
            listingId: listing.id,
            listingSummary,
            societyId: listing.societyId,
            societyName: listing.societyName,
            buyerName: profile.displayName,
            buyerPhone: profile.phoneNumber,
            message: trimmedMessage,
            pricePkr: listing.pricePkr,
          }),
        }).catch(() => {});
      }

      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not submit inquiry. Please verify your session and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-[#1F3B08]/15 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#6BB11E]" />
            <div>
              <h2 className="text-base font-bold">100% Agency Escrow Inquiry</h2>
              <p className="text-xs text-white/80">
                Seller identity protected · Managed by greenproperties.pk
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close escrow inquiry"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Property Summary */}
          <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6558]">
                <SocietyLogo
                  societyId={listing.societyId}
                  societyName={listing.societyName}
                  logoUrl={society?.logoUrl}
                  size="xs"
                />
                <span>{listing.societyName} · {listing.blockName}</span>
              </span>
              <span className="text-xs font-bold text-[#1F3B08] tabular-nums">
                {formatPkrPrice(listing.pricePkr, listing.purpose)}
              </span>
            </div>
            <div className="text-sm font-bold text-[#111111]">
              {listing.sizeLabel} {listing.propertyType} ({listing.category})
            </div>
            {society && (
              <div className="pt-1.5 mt-1.5 border-t border-[#1F3B08]/10 flex items-center justify-between text-xs text-[#5A6558]">
                <span>
                  Escrow Desk: <strong className="text-[#111111]">{society.agentName}</strong> ({society.agentDesignation})
                </span>
                <span className="font-mono font-semibold text-[#1F3B08]">{society.agentPhone}</span>
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 p-3 rounded-xl bg-[#6BB11E]/10 border border-[#6BB11E]/25 text-xs text-[#1F3B08]">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Seller phone numbers are strictly confidential. Our assigned society director coordinates site viewing, NDC verification, and secure token/transfer.
            </span>
          </div>

          {submitted ? (
            <div className="py-4 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#6BB11E] mx-auto" />
              <h3 className="text-base font-bold text-[#111111]">
                Interest Lead Logged with Agency Escrow
              </h3>
              <p className="text-xs text-[#5A6558] leading-relaxed">
                Your inquiry is now tracked in our Escrow CRM (`NEW` stage). Our assigned society director will contact you on{' '}
                <strong className="font-mono text-[#111111]">{profile?.phoneNumber}</strong>.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-xl bg-[#1F3B08] text-white text-sm font-semibold hover:bg-[#0F3A1A]"
              >
                Back to Marketplace
              </button>
            </div>
          ) : !firebaseUser ? (
            <div className="space-y-3 pt-1">
              <p className="text-xs text-[#5A6558]">
                Sign in and verify your +92 mobile number to send an official escrow inquiry to GREEN Properties.
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-semibold transition-colors"
              >
                Sign In & Verify +92 Mobile
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/10">
                  <span className="text-[#5A6558] block">Verified Buyer</span>
                  <strong className="text-[#111111]">{profile?.displayName}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/10">
                  <span className="text-[#5A6558] block">Verified +92 Phone</span>
                  <strong className="text-[#1F3B08] font-mono inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    {profile?.phoneNumber || 'Pending'}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  Preferred Viewing Time / Notes for Agency
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {submitting ? 'Submitting to Escrow Desk...' : 'Submit Interest to Agency Escrow'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
