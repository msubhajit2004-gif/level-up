import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        // Inter is self-hosted by next/font (see app/layout.tsx); the rest is the fallback stack.
        sans: ["var(--font-sans)", "Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
      },
      colors: {
        // Neon lime: the primary accent, blended with the existing purple "brand" colour.
        neon: { 100: "#f0ffc2", 200: "#e4fb8c", 300: "#d6f65e", 400: "#c6f432", 500: "#a9d81a", 600: "#7fa40f", 700: "#566f0a" },
        brand: {
          100: "#ede9fe",
          200: "#ddd6fe",
          300: "#c4b5fd",
          400: "#a78bfa",
          500: "#8b5cf6",
          600: "#7c3aed",
          700: "#6d28d9",
        },
      },
      boxShadow: {
        glow: "0 0 40px -12px rgba(139, 92, 246, 0.45)",
        neon: "0 0 28px -6px rgba(198, 244, 50, 0.55)",
        glass: "inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -1px 0 rgba(255,255,255,0.04), 0 24px 48px -28px rgba(0,0,0,0.75)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: { "fade-up": "fade-up 0.3s ease-out both" },
    },
  },
  plugins: [],
};

export default config;
