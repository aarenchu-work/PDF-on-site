import { describe, expect, it } from 'vitest';
import {
  readSystemGlassTheme,
  readThemePreference,
  resolveGlassTheme,
  toggleThemePreference,
} from '../../state/theme';

describe('theme state helpers', () => {
  it('follows the system theme when preference is system', () => {
    expect(resolveGlassTheme('system', 'dark')).toBe('dark');
    expect(resolveGlassTheme('system', 'light')).toBe('light');
  });

  it('honors explicit theme overrides regardless of system theme', () => {
    expect(resolveGlassTheme('light', 'dark')).toBe('light');
    expect(resolveGlassTheme('dark', 'light')).toBe('dark');
  });

  it('toggles from system to opposite override and returns to system when toggled back', () => {
    const first = toggleThemePreference('system', 'dark');
    expect(first).toBe('light');
    expect(resolveGlassTheme(first, 'dark')).toBe('light');

    const second = toggleThemePreference(first, 'dark');
    expect(second).toBe('system');
    expect(resolveGlassTheme(second, 'dark')).toBe('dark');

    const lightFirst = toggleThemePreference('system', 'light');
    expect(lightFirst).toBe('dark');
    const lightSecond = toggleThemePreference(lightFirst, 'light');
    expect(lightSecond).toBe('system');
  });

  it('defaults safely in non-browser test environments', () => {
    expect(readSystemGlassTheme()).toBe('light');
    expect(readThemePreference()).toBe('system');
  });
});
