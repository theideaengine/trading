import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        coral: "#ff8a66",
        sea: "#6cc9da",
        navy: { dark: "#071b2b", mid: "#143650", light: "#0e2a3f" },
      },
    },
  },
  plugins: [],
};

export default config;
