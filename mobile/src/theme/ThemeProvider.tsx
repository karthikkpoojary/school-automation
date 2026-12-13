import React, { createContext, useContext, useState } from 'react';
import { useColorScheme } from 'react-native';
import { AppPalette, darkPalette, lightPalette } from './tokens';

interface ThemeContextValue {
  palette: AppPalette;
  isDark: boolean;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  palette: lightPalette,
  isDark: false,
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [overrideMode, setOverrideMode] = useState<'light' | 'dark' | null>(null);
  const effectiveMode = overrideMode ?? (systemScheme === 'dark' ? 'dark' : 'light');
  const palette = effectiveMode === 'dark' ? darkPalette : lightPalette;

  const toggleTheme = () => {
    setOverrideMode((prev) => {
      const current = prev ?? (systemScheme === 'dark' ? 'dark' : 'light');
      return current === 'dark' ? 'light' : 'dark';
    });
  };

  return (
    <ThemeContext.Provider value={{ palette, isDark: effectiveMode === 'dark', toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
