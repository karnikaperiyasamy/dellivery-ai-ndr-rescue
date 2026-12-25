import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

function vercelApiDevPlugin() {
  const routes: Array<{ pattern: RegExp; paramNames: string[]; modulePath: string }> = [
    { pattern: /^\/api\/health$/, paramNames: [], modulePath: '/api/health.ts' },
    { pattern: /^\/api\/dashboard$/, paramNames: [], modulePath: '/api/dashboard.ts' },
    { pattern: /^\/api\/analytics$/, paramNames: [], modulePath: '/api/analytics.ts' },
    { pattern: /^\/api\/agent-monitor$/, paramNames: [], modulePath: '/api/agent-monitor.ts' },
    { pattern: /^\/api\/audit$/, paramNames: [], modulePath: '/api/audit.ts' },
    { pattern: /^\/api\/settings$/, paramNames: [], modulePath: '/api/settings.ts' },
    { pattern: /^\/api\/escalations$/, paramNames: [], modulePath: '/api/escalations.ts' },
    { pattern: /^\/api\/reminders\/process$/, paramNames: [], modulePath: '/api/reminders/process.ts' },
    { pattern: /^\/api\/tms\/status$/, paramNames: [], modulePath: '/api/tms/status.ts' },
    { pattern: /^\/api\/tms\/sync$/, paramNames: [], modulePath: '/api/tms/sync.ts' },
    { pattern: /^\/api\/tms\/reconcile$/, paramNames: [], modulePath: '/api/tms/reconcile.ts' },
    { pattern: /^\/api\/webhooks\/tms$/, paramNames: [], modulePath: '/api/webhooks/tms.ts' },
    { pattern: /^\/api\/brands$/, paramNames: [], modulePath: '/api/brands/index.ts' },
    { pattern: /^\/api\/brands\/([^/]+)$/, paramNames: ['id'], modulePath: '/api/brands/[id].ts' },
    { pattern: /^\/api\/shipments$/, paramNames: [], modulePath: '/api/shipments/index.ts' },
    { pattern: /^\/api\/shipments\/([^/]+)$/, paramNames: ['id'], modulePath: '/api/shipments/[id].ts' },
    { pattern: /^\/api\/conversations$/, paramNames: [], modulePath: '/api/conversations/index.ts' },
    { pattern: /^\/api\/conversations\/([^/]+)\/messages$/, paramNames: ['id'], modulePath: '/api/conversations/[id]/messages.ts' },
    { pattern: /^\/api\/conversations\/([^/]+)$/, paramNames: ['id'], modulePath: '/api/conversations/[id]/index.ts' },
    { pattern: /^\/api\/evaluation\/run$/, paramNames: [], modulePath: '/api/evaluation/run.ts' },
    { pattern: /^\/api\/evaluation$/, paramNames: [], modulePath: '/api/evaluation/index.ts' },
    { pattern: /^\/api\/eval\/conversations\/([^/]+)\/messages$/, paramNames: ['id'], modulePath: '/api/eval/conversations/[id]/messages.ts' },
    { pattern: /^\/api\/eval\/conversations$/, paramNames: [], modulePath: '/api/eval/conversations/index.ts' },
  ];

  return {
    name: 'vercel-api-dev-middleware',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/')) {
          return next();
        }
        const urlObj = new URL(rawUrl, 'http://localhost');
        const pathname = urlObj.pathname.replace(/\/+$/, '') || '/';

        const matched = routes.find((r) => r.pattern.test(pathname));
        if (!matched) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'API route not found', path: pathname }));
          return;
        }

        const m = matched.pattern.exec(pathname)!;
        const query: Record<string, string | string[]> = {};
        urlObj.searchParams.forEach((value, key) => {
          const existing = query[key];
          if (existing === undefined) query[key] = value;
          else if (Array.isArray(existing)) existing.push(value);
          else query[key] = [existing, value];
        });
        matched.paramNames.forEach((name, idx) => {
          query[name] = decodeURIComponent(m[idx + 1]);
        });

        try {
          const mod = await server.ssrLoadModule(matched.modulePath);
          const handler = mod.default;
          if (typeof handler !== 'function') {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Invalid serverless handler' }));
            return;
          }
          const augReq = req as IncomingMessage & { query?: Record<string, string | string[]> };
          augReq.query = query;
          await handler(augReq, res);
        } catch (err) {
          console.error('[vite-api-dev]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Internal server error', message: err instanceof Error ? err.message : String(err) }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), vercelApiDevPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    emptyOutDir: true,
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-')) return 'charts-vendor';
          if (id.includes('lucide-react')) return 'icons-vendor';
          if (id.includes('react-router') || id.includes('react-dom') || id.includes('/react/')) return 'react-vendor';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
