import React from 'react';
import { Languages, Moon, Palette, Sun } from 'lucide-react';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import type { LanguageCode } from '../lib/i18n';

export const UtilityBar: React.FC = () => {
  const { darkMode, toggleDarkMode, themeId, setThemeId, language, setLanguage, t, themes, languages } =
    useThemeLanguage();

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* 5 Theme Choices */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-600 dark:text-neutral-300">
            <Palette className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            <span>{t('util.theme')}:</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('util.theme')}>
            {themes.map((th) => {
              const selected = themeId === th.id;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setThemeId(th.id)}
                  aria-pressed={selected}
                  title={th.name}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-white dark:bg-neutral-950 border-neutral-900 dark:border-white text-[#111111] dark:text-white font-semibold'
                      : 'bg-white/70 dark:bg-neutral-950/60 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-500'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: th.swatch }}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">{th.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dark Mode & Language Switcher */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-pressed={darkMode}
            aria-label={darkMode ? t('util.light') : t('util.dark')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-[#111111] dark:text-neutral-100 hover:border-neutral-400 dark:hover:border-neutral-500 font-medium transition-colors whitespace-nowrap"
          >
            {darkMode ? (
              <Sun className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            )}
            <span>{darkMode ? t('util.light') : t('util.dark')}</span>
          </button>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-[#111111] dark:text-neutral-100">
            <Languages className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
            <span className="sr-only">{t('util.language')}</span>
            <select
              aria-label={t('util.language')}
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="bg-transparent text-xs font-medium text-[#111111] dark:text-neutral-100 focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-white dark:bg-neutral-900 text-[#111111] dark:text-neutral-100">
                  {lang.nativeLabel}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
};
