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
        neon: { 100: "rgb(var(--neon-100) / <alpha-value>)", 200: "rgb(var(--neon-200) / <alpha-value>)", 300: "rgb(var(--neon-300) / <alpha-value>)", 400: "rgb(var(--neon-400) / <alpha-value>)", 500: "rgb(var(--neon-500) / <alpha-value>)", 600: "rgb(var(--neon-600) / <alpha-value>)", 700: "rgb(var(--neon-700) / <alpha-value>)", },
        // Text and fills that sit ON the accent: near-black ink in both modes (contrast checked per mode in globals.css).
        "on-neon": "rgb(var(--on-neon) / <alpha-value>)",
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
        // Depth on dark comes from surface steps and hairlines. These keep the old class names but carry no glow or colour.
        glow: "none",
        neon: "none",
        glass: "none",
        hi: "inset 0 1px 0 rgba(255,255,255,0.12)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: { "fade-up": "fade-up 0.3s cubic-bezier(0.22, 1, 0.36, 1) both" },
    },
  },
  plugins: [],
};

export default config;
