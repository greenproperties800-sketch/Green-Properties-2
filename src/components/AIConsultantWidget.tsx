import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowRight,
  Bot,
  Building2,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {formatPkrPrice} from '../lib/formatters';
import {HousingSociety, PropertyListing, SocietyManager} from '../types/realestate';
import {SocietyLogo} from './SocietyLogo';

interface GroundedSource {
  url: string;
  title: string;
}

interface AiMatchedListing {
  id: string;
  societyId: string;
  societyName: string;
  city: string;
  purpose: 'SELL' | 'RENT';
  areaStatus: 'DEVELOPED' | 'UNDER_DEVELOPED';
  blockName: string;
  category: 'RESIDENTIAL' | 'COMMERCIAL';
  propertyType: 'PLOT' | 'HOUSE' | 'PLAZA' | 'SHOP';
  sizeLabel: string;
  plotNumber: string;
  pricePkr: number;
  landCostPkr: number;
  developmentChargesPkr: number;
  paidAmountPkr: number;
  description: string;
  photos: string[];
  videoUrl: string;
  mapsUrl: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  matchedListings?: AiMatchedListing[];
  sources?: GroundedSource[];
  isError?: boolean;
  failedPrompt?: string;
}

interface AIConsultantWidgetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  societies: HousingSociety[];
  listings: PropertyListing[];
  managers: SocietyManager[];
  onViewSociety: (societyId: string) => void;
  onInquireListing: (listing: PropertyListing) => void;
}

const STARTER_PROMPTS = [
  '5 Marla house in West Lahore under 80 Lac',
  'Where to invest PKR 20 Lac right now?',
  'Which areas give the highest rental value?',
  'Compare DHA Lahore vs Bahria Town rates',
  'Show available commercial shops or plazas',
];

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  // Parse safe links [label](https://...), bold **...**, italic *...*, and inline code `...`
  const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
      return (
        <a
          key={key}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#1F3B08] underline decoration-[#6BB11E] underline-offset-2 font-semibold hover:text-[#0F3A1A]"
        >
          {linkMatch[1]}
        </a>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-bold text-[#111111]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="px-1 py-0.5 rounded bg-[#1F3B08]/8 text-[#1F3B08] font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

const SafeMarkdown: React.FC<{content: string}> = ({content}) => {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    if (listOrdered) {
      blocks.push(
        <ol
          key={`ol-${keySuffix}`}
          className="list-decimal list-inside space-y-1 text-[13px] leading-relaxed text-[#222920] pl-1"
        >
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item, `oli-${keySuffix}-${idx}`)}</li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul
          key={`ul-${keySuffix}`}
          className="list-disc list-inside space-y-1 text-[13px] leading-relaxed text-[#222920] pl-1"
        >
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item, `uli-${keySuffix}-${idx}`)}</li>
          ))}
        </ul>
      );
    }
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listOrdered) flushList(idx);
      listOrdered = false;
      listItems.push(bulletMatch[1]);
      return;
    }

    const orderedMatch = line.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listOrdered) flushList(idx);
      listOrdered = true;
      listItems.push(orderedMatch[1]);
      return;
    }

    flushList(idx);

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <h4
          key={`h-${idx}`}
          className="text-[13px] font-extrabold text-[#1F3B08] pt-1.5 tracking-tight"
        >
          {renderInlineMarkdown(headingMatch[1], `hd-${idx}`)}
        </h4>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="text-[13px] leading-relaxed text-[#222920]">
        {renderInlineMarkdown(line, `pg-${idx}`)}
      </p>
    );
  });

  flushList(lines.length);
  return <div className="space-y-1.5">{blocks}</div>;
};

export const AIConsultantWidget: React.FC<AIConsultantWidgetProps> = ({
  open,
  onOpenChange,
  societies,
  listings,
  managers,
  onViewSociety,
  onInquireListing,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const approvedListings = useMemo(
    () => listings.filter((l) => l.isApproved),
    [listings]
  );

  // Lookup full live PropertyListing for EscrowInquiryModal
  const listingById = useMemo(() => {
    const map = new Map<string, PropertyListing>();
    for (const l of approvedListings) {
      map.set(l.id, l);
    }
    return map;
  }, [approvedListings]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({behavior: 'smooth'});
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
  }, [open, messages.length, loading]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
    };

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({role: m.role, text: m.text}));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      // Send strictly sanitized public marketplace data (zero seller PII)
      const publicContext = {
        societies: societies.slice(0, 50).map((s) => ({
          id: s.id,
          name: s.name,
          city: s.city,
          description: s.description,
          approvalAuthority: s.approvalAuthority,
          nocNumber: s.nocNumber,
          transferOffice: s.transferOffice,
          helpline: s.helpline,
          isComingSoon: s.isComingSoon,
          developedBlocks: s.developedBlocks,
          underDevelopedBlocks: s.underDevelopedBlocks,
          predefinedSizes: s.predefinedSizes || [],
        })),
        listings: approvedListings.slice(0, 120).map((l) => ({
          id: l.id,
          societyId: l.societyId,
          societyName: l.societyName,
          city: l.city,
          purpose: l.purpose,
          areaStatus: l.areaStatus,
          blockName: l.blockName,
          category: l.category,
          propertyType: l.propertyType,
          sizeLabel: l.sizeLabel,
          plotNumber: l.plotNumber,
          pricePkr: l.pricePkr,
          landCostPkr: l.landCostPkr,
          developmentChargesPkr: l.developmentChargesPkr,
          paidAmountPkr: l.paidAmountPkr,
          description: l.description.slice(0, 500),
          photos: l.photos
            .filter((p) => p.startsWith('https://') || p.startsWith('http://') || p.startsWith('/'))
            .slice(0, 1),
          videoUrl: l.videoUrl,
          mapsUrl: l.mapsUrl,
          isApproved: true,
          status: 'APPROVED',
        })),
        managers: managers
          .filter((m) => m.isActive)
          .slice(0, 40)
          .map((m) => ({
            id: m.id,
            societyId: m.societyId,
            societyName: m.societyName,
            fullName: m.fullName,
            phoneNumber: m.phoneNumber,
            officeAddress: m.officeAddress,
            isActive: true,
          })),
      };

      const res = await fetch('/api/ai/consultant', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          message: question,
          history: historyPayload,
          context: publicContext,
        }),
      });

      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as {
            reply?: string;
            matchedListings?: AiMatchedListing[];
            sources?: GroundedSource[];
            error?: string;
          })
        : {error: 'Unexpected server response. Please try again.'};

      if (!res.ok || !data.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: data.error || 'Could not get a response from the AI Consultant.',
            isError: true,
            failedPrompt: question,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || '',
          matchedListings: Array.isArray(data.matchedListings) ? data.matchedListings : [],
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: 'Network error reaching the AI Consultant. Please check your connection and try again.',
          isError: true,
          failedPrompt: question,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendQuestion(input);
    }
  };

  const buildFallbackListing = (m: AiMatchedListing): PropertyListing =>
    listingById.get(m.id) || {
      id: m.id,
      societyId: m.societyId,
      societyName: m.societyName,
      city: m.city,
      purpose: m.purpose,
      areaStatus: m.areaStatus,
      blockName: m.blockName,
      category: m.category,
      propertyType: m.propertyType,
      sizeLabel: m.sizeLabel,
      plotNumber: m.plotNumber,
      pricePkr: m.pricePkr,
      landCostPkr: m.landCostPkr,
      developmentChargesPkr: m.developmentChargesPkr,
      paidAmountPkr: m.paidAmountPkr,
      description: m.description,
      photos: m.photos,
      videoUrl: m.videoUrl,
      mapLat: 31.4697,
      mapLng: 74.4094,
      mapsUrl: m.mapsUrl || 'https://maps.google.com/?q=31.469700,74.409400',
      sellerId: 'escrow_protected',
      status: 'APPROVED',
      isApproved: true,
      isRejected: false,
      rejectionTags: [],
      rejectionReason: '',
    };

  return (
    <>
      {/* Prominent Floating AI Consultant Icon on Front Page */}
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Open AI Real Estate Consultant"
          className="fixed bottom-16 right-4 sm:bottom-14 sm:right-6 z-40 group flex items-center gap-2.5 pl-3.5 pr-3.5 sm:pr-4 py-3 rounded-full bg-[#1F3B08] hover:bg-[#0F3A1A] text-white shadow-2xl border-2 border-[#6BB11E] transition-all hover:-translate-y-0.5 cursor-pointer"
        >
          <span className="relative flex items-center justify-center w-8 h-8 rounded-full bg-[#6BB11E] text-[#0F3A1A]">
            <Sparkles className="w-4 h-4 stroke-[2.5]" />
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-[#1F3B08] animate-pulse" />
          </span>
          <span className="hidden sm:flex flex-col items-start leading-tight text-left">
            <span className="text-xs font-extrabold tracking-wide text-white">
              Ask AI Consultant
            </span>
            <span className="text-[10px] font-medium text-[#B8E586]">
              Properties · Rates · Advice
            </span>
          </span>
        </button>
      )}

      {/* Expandable AI Consultant Chat Drawer / Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-end justify-end sm:p-5 bg-black/45 sm:bg-black/25 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <section
            role="dialog"
            aria-label="GREEN Properties AI Real Estate Consultant"
            className="w-full sm:w-[440px] h-[92vh] sm:h-[640px] sm:max-h-[86vh] bg-white sm:rounded-2xl rounded-t-2xl shadow-2xl border border-[#1F3B08]/20 flex flex-col overflow-hidden"
          >
            {/* Header */}
            <header className="px-4 py-3.5 bg-[#1F3B08] text-white flex items-center justify-between gap-3 shrink-0 border-b-2 border-[#6BB11E]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#6BB11E] text-[#0F3A1A] flex items-center justify-center shrink-0 shadow-xs">
                  <Bot className="w-5 h-5 stroke-[2.4]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold tracking-tight truncate">
                    GREEN AI Property Consultant
                  </h2>
                  <p className="text-[11px] text-[#C8E9A0] flex items-center gap-1 truncate">
                    <Globe className="w-3 h-3 shrink-0" />
                    <span>Live Website Search + Web Market Rates</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Close AI Consultant"
                  className="p-2 rounded-lg text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </header>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#F5F7F4]">
              {messages.length === 0 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-white border border-[#1F3B08]/12 shadow-xs space-y-2">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1F3B08]">
                      <Sparkles className="w-3.5 h-3.5 text-[#6BB11E]" />
                      Pakistan Real Estate Advisor
                    </div>
                    <p className="text-[13px] text-[#222920] leading-relaxed">
                      Ask about <strong>available listings</strong> on GREEN Properties, average rates per Marla,{' '}
                      <strong>rental yields</strong>, block comparisons, or where to invest your budget in PKR.
                    </p>
                    <div className="pt-1 flex items-center gap-1.5 text-[11px] text-[#5A6558]">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#6BB11E] shrink-0" />
                      <span>
                        Scanning {societies.length} societies &amp; {approvedListings.length} verified listings · 100% Escrow protected
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#5A6558] px-1">
                      Try asking
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendQuestion(prompt)}
                          className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#EAF4DC] border border-[#1F3B08]/12 hover:border-[#6BB11E] text-xs font-semibold text-[#1F3B08] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <span>{prompt}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#6BB11E] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                      msg.role === 'user'
                        ? 'bg-[#1F3B08] text-white text-[13px] leading-relaxed rounded-br-sm'
                        : msg.isError
                        ? 'bg-red-50 border border-red-200 text-red-800 text-xs rounded-bl-sm'
                        : 'bg-white border border-[#1F3B08]/12 text-[#111111] rounded-bl-sm'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    ) : msg.isError ? (
                      <div className="space-y-2">
                        <p className="font-medium leading-relaxed">{msg.text}</p>
                        {msg.failedPrompt && (
                          <button
                            type="button"
                            onClick={() => void sendQuestion(msg.failedPrompt!)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Retry
                          </button>
                        )}
                      </div>
                    ) : (
                      <SafeMarkdown content={msg.text} />
                    )}
                  </div>

                  {/* Matched Live Properties from GREEN Properties */}
                  {msg.matchedListings && msg.matchedListings.length > 0 && (
                    <div className="w-full mt-2.5 space-y-2">
                      <div className="flex items-center gap-1.5 px-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1F3B08]">
                        <Building2 className="w-3.5 h-3.5 text-[#6BB11E]" />
                        <span>Live on GREEN Properties ({msg.matchedListings.length})</span>
                      </div>
                      <div className="space-y-2">
                        {msg.matchedListings.map((item) => (
                          <div
                            key={item.id}
                            className="p-3 rounded-xl bg-white border border-[#1F3B08]/15 shadow-xs space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                <SocietyLogo
                                  societyId={item.societyId}
                                  societyName={item.societyName}
                                  societies={societies}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-extrabold text-[#111111] truncate">
                                    {item.sizeLabel} {item.propertyType}
                                  </div>
                                  <div className="text-[11px] text-[#5A6558] flex items-center gap-1 truncate">
                                    <MapPin className="w-3 h-3 shrink-0 text-[#6BB11E]" />
                                    <span className="truncate">
                                      {item.societyName} · {item.blockName} ({item.city})
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  item.purpose === 'RENT'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-[#6BB11E]/20 text-[#1F3B08]'
                                }`}
                              >
                                {item.purpose === 'RENT' ? 'RENT' : 'SALE'}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1F3B08]/8">
                              <div className="font-mono text-xs font-extrabold text-[#1F3B08]">
                                {formatPkrPrice(item.pricePkr, item.purpose)}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onViewSociety(item.societyId);
                                    onOpenChange(false);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-[#F5F7F4] hover:bg-[#EAF4DC] border border-[#1F3B08]/15 text-[11px] font-bold text-[#1F3B08] cursor-pointer"
                                >
                                  View
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onInquireListing(buildFallbackListing(item));
                                    onOpenChange(false);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#1F3B08] hover:bg-[#0F3A1A] text-[11px] font-bold text-white cursor-pointer"
                                >
                                  Escrow Inquiry
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Grounded Web Citations */}
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="w-full mt-2 px-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#5A6558] mb-1 flex items-center gap-1">
                        <Globe className="w-3 h-3 text-[#6BB11E]" />
                        <span>Market Sources</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-[#EAF4DC] border border-[#1F3B08]/12 text-[11px] font-medium text-[#1F3B08] max-w-[200px]"
                          >
                            <span className="truncate">{src.title}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0 text-[#6BB11E]" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex items-start">
                  <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-white border border-[#1F3B08]/12 shadow-xs flex items-center gap-2 text-xs font-medium text-[#1F3B08]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#6BB11E]" />
                    <span>Searching live listings &amp; market rates…</span>
                  </div>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuestion(input);
              }}
              className="p-3 bg-white border-t border-[#1F3B08]/12 shrink-0"
            >
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={1}
                  maxLength={1000}
                  placeholder="Ask about plots, houses, rent, budgets (e.g. 5 Marla 80 Lac)…"
                  className="flex-1 resize-none max-h-24 px-3.5 py-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 focus:border-[#6BB11E] focus:outline-none text-xs sm:text-[13px] text-[#111111] placeholder:text-[#748071]"
                />
                <button
                  type="submit"
                  disabled={loading || input.trim().length < 2}
                  aria-label="Send question"
                  className="h-10 w-10 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#6BB11E]" />
                  ) : (
                    <Send className="w-4 h-4 text-[#6BB11E]" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-[#6B7669] text-center">
                AI responses combine live GREEN Properties listings &amp; web trends — verify final prices via Escrow.
              </p>
            </form>
          </section>
        </div>
      )}
    </>
  );
};
