import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: {
    "process.env": {
      IS_PREACT: "false",
    },
  },
  server: {
    port: 5173,
  },
});
