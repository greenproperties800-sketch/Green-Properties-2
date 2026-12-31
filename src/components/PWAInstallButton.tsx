import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {Download, PlusSquare, Share, X} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowIOSGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  // Never show the install button when already running in standalone mode
  if (isInstalled) {
    return null;
  }

  // Android / Desktop Chrome native install prompt
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6BB11E] hover:bg-[#5ca016] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  // iPhone / iPad Safari manual Home Screen installation modal
  if (isIOS) {
    const modal = showIOSGuide
      ? createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
            onClick={() => setShowIOSGuide(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-modal-title"
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-[#1F3B08]/15"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/apple-touch-icon.png"
                    alt="Green Properties app icon"
                    className="w-11 h-11 rounded-xl border border-[#1F3B08]/15 object-cover shrink-0 shadow-xs"
                  />
                  <div>
                    <h3
                      id="ios-install-modal-title"
                      className="text-base font-bold text-[#111111] leading-tight"
                    >
                      Install Green Properties on iPhone
                    </h3>
                    <p className="text-xs text-[#5A6558] mt-0.5">Safari Home Screen App</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="p-1.5 rounded-lg text-[#5A6558] hover:text-[#111111] hover:bg-[#F5F7F4] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="mt-4 text-xs text-[#5A6558] leading-relaxed">
                To install Green Properties on iPhone:
              </p>

              <ol className="mt-3 space-y-2.5 text-sm text-[#111111]">
                <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10">
                  <span className="w-6 h-6 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span className="leading-snug">
                    Tap the <strong>Share</strong> button{' '}
                    <Share className="inline w-4 h-4 text-[#1F3B08] align-text-bottom" /> in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10">
                  <span className="w-6 h-6 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span className="leading-snug">
                    Tap <strong>&apos;Add to Home Screen&apos;</strong>{' '}
                    <PlusSquare className="inline w-4 h-4 text-[#1F3B08] align-text-bottom" />.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10">
                  <span className="w-6 h-6 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span className="leading-snug">
                    Tap <strong>&apos;Add&apos;</strong> in the top-right corner.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#1F3B08] py-2.5 text-sm font-semibold text-white hover:bg-[#0F3A1A] transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6BB11E] hover:bg-[#5ca016] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Install App
        </button>
        {modal}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-amber-600 text-white text-xs font-medium py-1.5 px-4 text-center">
      Offline Mode — Showing cached Green Properties shell &amp; catalog data. Live submissions resume when connected.
    </div>
  );
};
