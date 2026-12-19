import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Lock,
  MapPin,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import {useAuth} from '../contexts/AuthContext';
import {
  buildGoogleMapsUrl,
  formatCompactPkr,
  normalizeYouTubeUrl,
  parseCoordsFromMapsUrl,
  uploadCompressedPhoto,
} from '../lib/formatters';
import {createPropertySubmission} from '../services/marketplaceService';
import {
  AreaStatus,
  DEFAULT_PREDEFINED_SIZES,
  HousingSociety,
  ListingPurpose,
  PropertyCategory,
  PropertyType,
  VALIDATION_LIMITS,
} from '../types/realestate';

interface SellPropertyModalProps {
  open: boolean;
  societies: HousingSociety[];
  onClose: () => void;
  onRequireAuth: () => void;
  onSubmitted: () => void;
}

export const SellPropertyModal: React.FC<SellPropertyModalProps> = ({
  open,
  societies,
  onClose,
  onRequireAuth,
  onSubmitted,
}) => {
  const {firebaseUser, profile} = useAuth();
  const activeSocieties = useMemo(
    () => societies.filter((s) => !s.isComingSoon && (s.allowSellFlow || s.allowRentFlow)),
    [societies]
  );

  const [societyId, setSocietyId] = useState('');
  const [purpose, setPurpose] = useState<ListingPurpose>('SELL');
  const [areaStatus, setAreaStatus] = useState<AreaStatus>('DEVELOPED');
  const [blockName, setBlockName] = useState('');
  const [category, setCategory] = useState<PropertyCategory>('RESIDENTIAL');
  const [propertyType, setPropertyType] = useState<PropertyType>('HOUSE');
  const [sizePreset, setSizePreset] = useState(DEFAULT_PREDEFINED_SIZES[2] || '5 Marla');
  const [customSize, setCustomSize] = useState('');
  const [plotNumber, setPlotNumber] = useState('');

  // Financials
  const [pricePkr, setPricePkr] = useState('');
  const [landCostPkr, setLandCostPkr] = useState('');
  const [devChargesPkr, setDevChargesPkr] = useState('');
  const [paidAmountPkr, setPaidAmountPkr] = useState('');
  const [description, setDescription] = useState('');

  // Media & Location
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [youtubeLink, setYoutubeLink] = useState('');
  const [mapsInput, setMapsInput] = useState('https://maps.google.com/?q=31.469700,74.409400');
  const [mapLat, setMapLat] = useState(31.4697);
  const [mapLng, setMapLng] = useState(74.4094);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedOk, setSubmittedOk] = useState(false);

  const selectedSociety = useMemo(
    () => societies.find((s) => s.id === societyId) || null,
    [societies, societyId]
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setSubmittedOk(false);
    if (!societyId && activeSocieties.length > 0) {
      setSocietyId(activeSocieties[0].id);
    }
  }, [open, activeSocieties, societyId]);

  // Keep dynamic schema fields synchronized with Admin-configured society rules
  useEffect(() => {
    if (!selectedSociety) return;
    if (purpose === 'SELL' && !selectedSociety.allowSellFlow && selectedSociety.allowRentFlow) {
      setPurpose('RENT');
    } else if (
      purpose === 'RENT' &&
      !selectedSociety.allowRentFlow &&
      selectedSociety.allowSellFlow
    ) {
      setPurpose('SELL');
    }

    if (
      areaStatus === 'UNDER_DEVELOPED' &&
      (!selectedSociety.allowUnderDeveloped ||
        selectedSociety.underDevelopedBlocks.length === 0)
    ) {
      setAreaStatus('DEVELOPED');
    }

    const blocks =
      areaStatus === 'DEVELOPED'
        ? selectedSociety.developedBlocks
        : selectedSociety.underDevelopedBlocks;
    if (blocks.length > 0 && !blocks.includes(blockName)) {
      setBlockName(blocks[0]);
    }
  }, [selectedSociety, purpose, areaStatus, blockName]);

  const predefinedSizeOptions = useMemo(() => {
    const raw =
      selectedSociety?.predefinedSizes && selectedSociety.predefinedSizes.length > 0
        ? selectedSociety.predefinedSizes
        : DEFAULT_PREDEFINED_SIZES;
    const unique = Array.from(
      new Set(
        raw
          .map((s) => s.trim())
          .filter((s) => s.length >= 2 && s.toUpperCase() !== 'OTHERS')
      )
    );
    return unique.length > 0 ? unique : DEFAULT_PREDEFINED_SIZES;
  }, [selectedSociety]);

  useEffect(() => {
    if (sizePreset !== 'OTHERS' && !predefinedSizeOptions.includes(sizePreset)) {
      setSizePreset(predefinedSizeOptions[0] || 'OTHERS');
    }
  }, [predefinedSizeOptions, sizePreset]);

  // Enforce automatic hiding of PLOT when RENT is selected
  const allowedPropertyTypes = useMemo<PropertyType[]>(() => {
    if (category === 'RESIDENTIAL') {
      return purpose === 'RENT' ? ['HOUSE'] : ['PLOT', 'HOUSE'];
    }
    return purpose === 'RENT' ? ['PLAZA', 'SHOP'] : ['PLOT', 'PLAZA', 'SHOP'];
  }, [category, purpose]);

  useEffect(() => {
    if (!allowedPropertyTypes.includes(propertyType)) {
      setPropertyType(allowedPropertyTypes[0]);
    }
  }, [allowedPropertyTypes, propertyType]);

  if (!open) return null;

  const blockOptions = selectedSociety
    ? areaStatus === 'DEVELOPED'
      ? selectedSociety.developedBlocks
      : selectedSociety.underDevelopedBlocks
    : [];

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remainingSlots = 5 - photoFiles.length;
    const picked = files.slice(0, remainingSlots);
    setPhotoFiles((prev) => [...prev, ...picked]);
    setPhotoPreviews((prev) => [
      ...prev,
      ...picked.map((f) => URL.createObjectURL(f)),
    ]);
    e.target.value = '';
  };

  const removePhoto = (idx: number) => {
    URL.revokeObjectURL(photoPreviews[idx]);
    setPhotoFiles((prev) => prev.filter((_, i) => i !== idx));
    setPhotoPreviews((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setMapLat(lat);
        setMapLng(lng);
        setMapsInput(buildGoogleMapsUrl(lat, lng));
      },
      () => {
        setError('Location permission denied. You can paste a Google Maps URL or coordinates manually.');
      }
    );
  };

  const handleMapsUrlChange = (val: string) => {
    setMapsInput(val);
    const parsed = parseCoordsFromMapsUrl(val);
    if (parsed) {
      setMapLat(parsed.lat);
      setMapLng(parsed.lng);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!firebaseUser || !profile?.phoneVerified) {
      onRequireAuth();
      return;
    }

    if (!selectedSociety || selectedSociety.isComingSoon) {
      setError('Please select an active (non-Coming Soon) Housing Society.');
      return;
    }

    if (!blockName) {
      setError('Please select a valid block for this society.');
      return;
    }

    const finalSize = sizePreset === 'OTHERS' ? customSize.trim() : sizePreset;
    if (!finalSize || finalSize.length < 2) {
      setError('Please enter a valid property size (at least 2 characters).');
      return;
    }

    const asking = Number(pricePkr);
    if (!Number.isFinite(asking) || asking <= 0) {
      setError('Please enter a valid positive PKR amount.');
      return;
    }

    const isUnderDevSell = purpose === 'SELL' && areaStatus === 'UNDER_DEVELOPED';
    const landCost = isUnderDevSell ? Number(landCostPkr) || 0 : 0;
    const devCharges = isUnderDevSell ? Number(devChargesPkr) || 0 : 0;
    const paidAmount = isUnderDevSell ? Number(paidAmountPkr) || 0 : 0;

    let normalizedYtUrl = '';
    if (youtubeLink.trim()) {
      const parsedYt = normalizeYouTubeUrl(youtubeLink);
      if (!parsedYt) {
        setError('Please enter a valid YouTube video link (e.g. https://www.youtube.com/watch?v=... or https://youtu.be/...).');
        return;
      }
      normalizedYtUrl = parsedYt;
    }

    setSubmitting(true);
    try {
      const listingId = `prop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const uploadedPhotos: string[] = [];
      for (let i = 0; i < photoFiles.length; i++) {
        const url = await uploadCompressedPhoto(photoFiles[i], listingId, i);
        uploadedPhotos.push(url);
      }

      const uploadedVideoUrl = normalizedYtUrl;

      const finalMapsUrl = mapsInput.trim() || buildGoogleMapsUrl(mapLat, mapLng);

      await createPropertySubmission(
        {
          id: listingId,
          societyId: selectedSociety.id,
          societyName: selectedSociety.name,
          city: selectedSociety.city,
          purpose,
          areaStatus,
          blockName,
          category,
          propertyType,
          sizeLabel: finalSize,
          plotNumber: selectedSociety.allowPlotNumber ? plotNumber.trim() : '',
          pricePkr: asking,
          landCostPkr: landCost,
          developmentChargesPkr: devCharges,
          paidAmountPkr: paidAmount,
          description:
            description.trim() ||
            `${finalSize} ${propertyType} in ${selectedSociety.name} (${blockName}). Verified through GREEN Properties Escrow.`,
          photos: uploadedPhotos,
          videoUrl: uploadedVideoUrl,
          mapLat,
          mapLng,
          mapsUrl: finalMapsUrl,
          sellerId: firebaseUser.uid,
          status: 'PENDING',
          isApproved: false,
          isRejected: false,
          rejectionTags: [],
          rejectionReason: '',
        },
        {
          listingId,
          sellerId: firebaseUser.uid,
          sellerName: profile.displayName,
          sellerPhone: profile.phoneNumber,
          sellerEmail: profile.email || '',
        }
      );

      setSubmittedOk(true);
      onSubmitted();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Submission failed. Verify your connection and society selection.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/15 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold">
              Submit Property to GREEN Properties Escrow
            </h2>
            <p className="text-xs text-white/80">
              All submissions enter PENDING Admin Audit · Seller phone stays 100% private
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close sell form"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {!firebaseUser ? (
            <div className="py-8 text-center space-y-4">
              <Lock className="w-10 h-10 text-[#1F3B08] mx-auto" />
              <div>
                <h3 className="text-base font-bold text-[#111111]">
                  Sign In & +92 Verification Required
                </h3>
                <p className="mt-1 text-sm text-[#5A6558] max-w-md mx-auto">
                  Verify your account with Google/Facebook and your +92 mobile number before submitting a property to our Admin Audit Queue.
                </p>
              </div>
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-6 py-2.5 rounded-xl bg-[#1F3B08] text-white text-sm font-semibold hover:bg-[#0F3A1A]"
              >
                Sign In to Submit Property
              </button>
            </div>
          ) : submittedOk ? (
            <div className="py-8 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-[#6BB11E] mx-auto" />
              <div>
                <h3 className="text-lg font-bold text-[#111111]">
                  Property Submitted for Admin Audit
                </h3>
                <p className="mt-1.5 text-sm text-[#5A6558] max-w-md mx-auto">
                  Your listing is now in <strong className="text-[#111111]">PENDING</strong> status. Once approved by our compliance team, it goes live with 100% escrow privacy.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-6 py-2.5 rounded-xl bg-[#1F3B08] text-white text-sm font-semibold hover:bg-[#0F3A1A]"
              >
                Return to Marketplace
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Step 1: Active Housing Society */}
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  1. Select Housing Society (Coming Soon societies locked)
                </label>
                <select
                  required
                  value={societyId}
                  onChange={(e) => setSocietyId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                >
                  {societies.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.isComingSoon}>
                      {s.name} ({s.city}) {s.isComingSoon ? '— COMING SOON (Locked)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2 & 3: Purpose + Area Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    2. Listing Purpose
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
                    <button
                      type="button"
                      disabled={!selectedSociety?.allowSellFlow}
                      onClick={() => setPurpose('SELL')}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-40 ${
                        purpose === 'SELL'
                          ? 'bg-[#1F3B08] text-white'
                          : 'text-[#5A6558] hover:text-[#111111]'
                      }`}
                    >
                      SELL
                    </button>
                    <button
                      type="button"
                      disabled={!selectedSociety?.allowRentFlow}
                      onClick={() => setPurpose('RENT')}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-40 ${
                        purpose === 'RENT'
                          ? 'bg-[#1F3B08] text-white'
                          : 'text-[#5A6558] hover:text-[#111111]'
                      }`}
                    >
                      RENT
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    3. Area Status
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
                    <button
                      type="button"
                      onClick={() => setAreaStatus('DEVELOPED')}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        areaStatus === 'DEVELOPED'
                          ? 'bg-[#1F3B08] text-white'
                          : 'text-[#5A6558] hover:text-[#111111]'
                      }`}
                    >
                      DEVELOPED
                    </button>
                    <button
                      type="button"
                      disabled={
                        !selectedSociety?.allowUnderDeveloped ||
                        selectedSociety.underDevelopedBlocks.length === 0
                      }
                      onClick={() => setAreaStatus('UNDER_DEVELOPED')}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-40 ${
                        areaStatus === 'UNDER_DEVELOPED'
                          ? 'bg-[#1F3B08] text-white'
                          : 'text-[#5A6558] hover:text-[#111111]'
                      }`}
                    >
                      UNDER-DEV
                    </button>
                  </div>
                </div>
              </div>

              {/* Step 4 & 5: Block Name + Category + Property Type */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    4. Block Name
                  </label>
                  <select
                    required
                    value={blockName}
                    onChange={(e) => setBlockName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-white"
                  >
                    {blockOptions.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    5a. Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PropertyCategory)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-white"
                  >
                    <option value="RESIDENTIAL">RESIDENTIAL</option>
                    <option value="COMMERCIAL">COMMERCIAL</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    5b. Property Type
                  </label>
                  <select
                    value={propertyType}
                    onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-white"
                  >
                    {allowedPropertyTypes.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Step 6: Size + Optional Plot/Unit Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    6. Property Size
                  </label>
                  <select
                    value={sizePreset}
                    onChange={(e) => setSizePreset(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-white"
                  >
                    {predefinedSizeOptions.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                    <option value="OTHERS">OTHERS (Enter Custom / Out-Size Plot)</option>
                  </select>
                  {sizePreset === 'OTHERS' && (
                    <input
                      type="text"
                      required
                      maxLength={VALIDATION_LIMITS.sizeLabelMaxLength}
                      value={customSize}
                      onChange={(e) => setCustomSize(e.target.value)}
                      placeholder="Enter out-size plot/property size (e.g. 6.5 Marla, 14 Marla, 2400 Sq. Ft.)"
                      className="mt-2 w-full px-3 py-2 rounded-xl border border-[#1F3B08]/20 text-sm"
                    />
                  )}
                </div>

                {selectedSociety?.allowPlotNumber && (
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                      Plot / House / Shop Number (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.plotNumberMaxLength}
                      value={plotNumber}
                      onChange={(e) => setPlotNumber(e.target.value)}
                      placeholder="e.g. Plot 214-C or Shop G-04"
                      className="w-full px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                    />
                  </div>
                )}
              </div>

              {/* Step 7: Conditional Financial Fields */}
              {purpose === 'SELL' && areaStatus === 'UNDER_DEVELOPED' ? (
                <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 space-y-3">
                  <div className="text-xs font-bold text-[#1F3B08]">
                    7. Under-Developed Installment & Asking Breakdown (PKR)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
                        Total Land Cost (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={landCostPkr}
                        onChange={(e) => setLandCostPkr(e.target.value)}
                        placeholder="e.g. 14500000"
                        className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
                        Total Development Charges (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={devChargesPkr}
                        onChange={(e) => setDevChargesPkr(e.target.value)}
                        placeholder="e.g. 3500000"
                        className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
                        Paid Amount (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={paidAmountPkr}
                        onChange={(e) => setPaidAmountPkr(e.target.value)}
                        placeholder="e.g. 15800000"
                        className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
                        Asking Price (PKR){' '}
                        {Number(pricePkr) > 0 && (
                          <span className="text-[#1F3B08]">({formatCompactPkr(Number(pricePkr))})</span>
                        )}
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={pricePkr}
                        onChange={(e) => setPricePkr(e.target.value)}
                        placeholder="e.g. 16800000"
                        className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-sm tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                    7. {purpose === 'RENT' ? 'Monthly Rent (PKR)' : 'Total Asking Price (PKR)'}{' '}
                    {Number(pricePkr) > 0 && (
                      <span className="text-[#1F3B08] font-bold">
                        ({formatCompactPkr(Number(pricePkr))})
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={pricePkr}
                    onChange={(e) => setPricePkr(e.target.value)}
                    placeholder={purpose === 'RENT' ? 'e.g. 135000' : 'e.g. 42500000'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  Property Details & Features{' '}
                  {purpose === 'RENT' ? '(Required for Rent)' : '(Do not include phone numbers)'}
                </label>
                <textarea
                  rows={3}
                  required={purpose === 'RENT'}
                  maxLength={VALIDATION_LIMITS.descriptionMaxLength}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe street width, facing direction, bedrooms, finishing, or installment status. Phone numbers in description or watermarks will be disapproved."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                />
              </div>

              {/* Step 8: Media & Google Maps Pin */}
              <div className="space-y-3 p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111111]">
                    8. Photos (up to 5, auto-compressed) & YouTube Video Link
                  </span>
                  <span className="text-[11px] text-[#5A6558] tabular-nums">
                    {photoFiles.length}/5 Photos
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {photoPreviews.map((src, i) => (
                    <div
                      key={i}
                      className="relative w-20 h-16 rounded-lg overflow-hidden border border-[#1F3B08]/20 bg-white"
                    >
                      <img src={src} alt={`Upload ${i + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removePhoto(i)}
                        className="absolute top-1 right-1 p-0.5 rounded bg-black/70 text-white"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  {photoFiles.length < 5 && (
                    <label className="w-20 h-16 rounded-lg border border-dashed border-[#1F3B08]/30 bg-white hover:border-[#6BB11E] flex flex-col items-center justify-center text-[10px] font-semibold text-[#1F3B08] cursor-pointer">
                      <ImagePlus className="w-4 h-4 mb-0.5" />
                      Add Photo
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handlePhotoChange}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                <div className="pt-1">
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    YouTube Video Link (Optional)
                  </label>
                  <div className="relative">
                    <Play className="w-3.5 h-3.5 text-red-600 absolute left-3 top-2.5" />
                    <input
                      type="url"
                      maxLength={VALIDATION_LIMITS.videoUrlMaxLength}
                      value={youtubeLink}
                      onChange={(e) => setYoutubeLink(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-[#1F3B08]/10">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#111111]">
                      Google Maps Pin
                    </label>
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F3B08] hover:underline"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#6BB11E]" />
                      Use GPS Pin
                    </button>
                  </div>
                  <input
                    type="url"
                    maxLength={VALIDATION_LIMITS.mapsUrlMaxLength}
                    value={mapsInput}
                    onChange={(e) => handleMapsUrlChange(e.target.value)}
                    placeholder="https://maps.google.com/?q=31.469700,74.409400"
                    className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white text-xs font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Uploading Media & Submitting...' : 'Submit Property for Admin Audit'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
