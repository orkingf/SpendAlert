import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const publicUrl = (env.VITE_PUBLIC_URL ?? "").trim().replace(/\/$/, "");
  return {
    plugins: [
      vue(),
      {
        name: "consume-reminder-social-preview",
        transformIndexHtml(html) {
          const metadata = publicUrl
            ? [
                `<meta property="og:image" content="${publicUrl}/og.png" />`,
                `<meta name="twitter:card" content="summary_large_image" />`,
                `<meta name="twitter:image" content="${publicUrl}/og.png" />`,
              ].join("\n    ")
            : "";
          return html.replace("<!--OG_IMAGE-->", metadata);
        },
      },
    ],
    server: {
      host: "127.0.0.1",
      port: 5173,
    },
    build: {
      target: "es2022",
      sourcemap: true,
    },
  };
});
