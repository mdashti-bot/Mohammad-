import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** GitHub Pages cannot send headers, so the content security policy goes in the page (build only). */
function contentSecurityPolicy(apiBaseUrl: string): Plugin {
  const policy = [
    "default-src 'self'",
    // The barcode reader is WebAssembly. This allows that without allowing eval.
    "script-src 'self' 'wasm-unsafe-eval'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${apiBaseUrl ? new URL(apiBaseUrl).origin : ''}`.trim(),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  return {
    // Relative paths work under any GitHub Pages repository name.
    base: './',
    plugins: [react(), contentSecurityPolicy(env.VITE_API_BASE_URL ?? '')],
    server: { port: 5173, strictPort: true },
  };
});
