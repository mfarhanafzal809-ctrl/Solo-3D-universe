import React, { useEffect, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __SOLO_DEFERRED_INSTALL__?: BeforeInstallPromptEvent | null;
  }
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    if (window.__SOLO_DEFERRED_INSTALL__) {
      setDeferredPrompt(window.__SOLO_DEFERRED_INSTALL__);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__SOLO_DEFERRED_INSTALL__ = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      window.__SOLO_DEFERRED_INSTALL__ = null;
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredPrompt ?? window.__SOLO_DEFERRED_INSTALL__;
    if (!promptEvent) return;
    // BeforeInstallPromptEvent is single-use; clear it before awaiting so a second click
    // cannot throw InvalidStateError if the user dismisses or Chrome rejects the prompt.
    window.__SOLO_DEFERRED_INSTALL__ = null;
    setDeferredPrompt(null);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
    } catch {
      // Browser declined or aborted the install dialog.
    }
  };

  if (isInstalled) return null;

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={install}
        data-testid="btn-pwa-install"
        className="flex h-8 sm:h-auto items-center justify-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-2 py-1 text-[10.5px] font-medium text-sky-200 transition-colors hover:bg-sky-500/30 hover:text-white cursor-pointer"
        title="Install Solo 3D Universe"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          data-testid="btn-ios-install"
          className="flex h-8 sm:h-auto items-center justify-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-2 py-1 text-[10.5px] font-medium text-sky-200 transition-colors hover:bg-sky-500/30 hover:text-white cursor-pointer"
          title="Install on iOS"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Install</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-[#0c1222] p-5 text-slate-100 shadow-2xl">
              <h3 className="font-[family-name:var(--font-display)] text-base font-semibold text-white">Install on iPhone / iPad</h3>
              <p className="mt-2 text-xs text-slate-300">
                1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-sky-600 py-2 text-xs font-medium text-white hover:bg-sky-500 transition cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
