export type GlassTheme = 'dark' | 'light';
export type ThemePreference = 'system' | GlassTheme;

export const THEME_PREFERENCE_KEY = 'archpdf-theme-preference';

export function readSystemGlassTheme(): GlassTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved = window.localStorage.getItem(THEME_PREFERENCE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
  return 'system';
}

export function persistThemePreference(preference: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    if (preference === 'system') {
      window.localStorage.removeItem(THEME_PREFERENCE_KEY);
    } else {
      window.localStorage.setItem(THEME_PREFERENCE_KEY, preference);
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
}

export function resolveGlassTheme(
  preference: ThemePreference,
  systemTheme: GlassTheme
): GlassTheme {
  return preference === 'system' ? systemTheme : preference;
}

export function toggleThemePreference(
  currentPreference: ThemePreference,
  systemTheme: GlassTheme
): ThemePreference {
  const currentResolved = resolveGlassTheme(currentPreference, systemTheme);
  const nextResolved: GlassTheme = currentResolved === 'dark' ? 'light' : 'dark';
  return nextResolved === systemTheme ? 'system' : nextResolved;
}

export function applyDocumentTheme(theme: GlassTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', theme === 'light' ? '#dfe3ea' : '#0d0d10');
  }

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', theme);
  }
}
