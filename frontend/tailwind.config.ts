import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Brand palette:
        // - Rose Meadow: #C59A9F
        // - Discrete Pink: #ECDDDE
        // - Light surface: #F4EDED
        // - Dark Kite: #341D1F
        rose: {
          50: "#F4EDED",
          100: "#F4EDED",
          200: "#ECDDDE",
          300: "#C59A9F",
          400: "#C59A9F",
          500: "#C59A9F",
          600: "#A57E82",
          700: "#7B565A",
          800: "#5A3F42",
          900: "#341D1F",
        },
      },
    },
  },
  plugins: [],
};

export default config;

