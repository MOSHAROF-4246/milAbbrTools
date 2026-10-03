import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import * as devCerts from 'office-addin-dev-certs'

export default defineConfig(async ({ command }) => {
  // Development / preview-এর সময়ই শুধু Office HTTPS certificate লাগবে.
  // Production build-এর সময় certificate code execute হবে না.
  const httpsOptions =
    command === 'serve'
      ? await devCerts.getHttpsServerOptions()
      : undefined

  return {
    plugins: [react()],

    // Keep the built bundle compatible with the Safari/WKWebView runtime
    // used by Office on macOS, including older Monterey-era WebKit.
    build: {
      target: 'safari15',
      cssTarget: 'safari15',

      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          admin: resolve(__dirname, 'admin.html'),
          commands: resolve(__dirname, 'commands.html'),
        },
      },
    },

    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      https: httpsOptions,
    },

    // Preview can still use the trusted Office development certificate.
    preview: {
      host: 'localhost',
      port: 5173,
      strictPort: true,
      https: httpsOptions,
    },
  }
})