"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { LOCALE_STORAGE_KEY, MESSAGES, detectBrowserLocale, normalizeLocale, type Locale } from "@/lib/i18n";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved) {
      setLocaleState(normalizeLocale(saved));
      return;
    }

    const browserLocale = detectBrowserLocale(navigator.language);
    setLocaleState(browserLocale);
  }, []);

  useEffect(() => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<LocaleContextValue>(() => {
    const messages = MESSAGES[locale];
    return {
      locale,
      setLocale: (next) => setLocaleState(next),
      t: (key: string) => messages[key] ?? key,
    };
  }, [locale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error("useLocale must be used inside LocaleProvider");
  }
  return ctx;
}
