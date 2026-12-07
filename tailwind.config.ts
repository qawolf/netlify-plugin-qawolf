import config from "@netlify/sdk/ui/react/tailwind-config";

export default {
  content: ["./src/ui/index.html", "./src/ui/**/*.{js,jsx,ts,tsx}"],
  presets: [config],
};
