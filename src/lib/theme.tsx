import { createContext, useContext, useEffect } from "react";

type Theme = "light" | "dark" | "system";
const darkTheme: { theme: Theme; setTheme: (t: Theme) => void } = {
  theme: "dark",
  setTheme: () => {},
};
const ThemeCtx = createContext(darkTheme);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return <ThemeCtx.Provider value={darkTheme}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
