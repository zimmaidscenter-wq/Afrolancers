import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  LANGUAGES,
  THEME_CHOICES,
  translateKey,
  type LanguageCode,
  type ThemeId,
} from '../lib/i18n';

interface ThemeLanguageContextValue {
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  toggleDarkMode: () => void;
  themeId: ThemeId;
  setThemeId: (id: ThemeId) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: string) => string;
  themes: typeof THEME_CHOICES;
  languages: typeof LANGUAGES;
}

const ThemeLanguageContext = createContext<ThemeLanguageContextValue | null>(null);

export const ThemeLanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('afrolancers_dark_mode');
      return saved === 'true';
    } catch {
      return false;
    }
  });

  const [themeId, setThemeId] = useState<ThemeId>(() => {
    try {
      const saved = localStorage.getItem('afrolancers_theme') as ThemeId | null;
      if (saved && THEME_CHOICES.some((t) => t.id === saved)) return saved;
    } catch {
      // Ignore storage failures
    }
    return 'classic';
  });

  const [language, setLanguage] = useState<LanguageCode>(() => {
    try {
      const saved = localStorage.getItem('afrolancers_lang') as LanguageCode | null;
      if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
    } catch {
      // Ignore storage failures
    }
    return 'en';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('afrolancers_dark_mode', String(darkMode));
    } catch {
      // Ignore
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
    try {
      localStorage.setItem('afrolancers_theme', themeId);
    } catch {
      // Ignore
    }
  }, [themeId]);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      localStorage.setItem('afrolancers_lang', language);
    } catch {
      // Ignore
    }
  }, [language]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((v) => !v);
  }, []);

  const t = useCallback((key: string) => translateKey(language, key), [language]);

  return (
    <ThemeLanguageContext.Provider
      value={{
        darkMode,
        setDarkMode,
        toggleDarkMode,
        themeId,
        setThemeId,
        language,
        setLanguage,
        t,
        themes: THEME_CHOICES,
        languages: LANGUAGES,
      }}
    >
      {children}
    </ThemeLanguageContext.Provider>
  );
};

export function useThemeLanguage() {
  const ctx = useContext(ThemeLanguageContext);
  if (!ctx) throw new Error('useThemeLanguage must be used inside ThemeLanguageProvider');
  return ctx;
}
