// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

export default defineConfig({
  vite: {
    plugins: [
      {
        name: "sanicenter-production-data-guard",
        apply: "build",
        transform(_code, id) {
          if (
            /(?:\.(?:test|spec)\.[cm]?[jt]sx?|[/\\](?:src[/\\]test|security|e2e)[/\\])(?:\?|$|[^?]*$)/.test(
              id,
            )
          )
            throw new Error("Los archivos de pruebas no pueden formar parte del build productivo.");
          if (/(?:^|[/\\])(?:demoData|local-fixtures)(?:\.[cm]?[jt]sx?)(?:\?|$)/.test(id))
            throw new Error(
              "Los datos de demostración no pueden formar parte de un build publicable.",
            );
          return null;
        },
        generateBundle(_options, bundle) {
          if (this.environment.name !== "client") return;
          const modules = Object.values(bundle).flatMap((output) =>
            output.type === "chunk" ? Object.keys(output.modules) : [],
          );
          const monitored = ["websocket-driver", "tar", "cross-spawn", "@firebase/database", "zod"];
          mkdirSync(".netlify/reports", { recursive: true });
          writeFileSync(
            ".netlify/reports/client-dependencies.json",
            JSON.stringify(
              {
                environment: "client",
                moduleCount: modules.length,
                monitoredPackagesIncluded: monitored.filter((name) =>
                  modules.some((id) => id.replaceAll("\\", "/").includes(`/node_modules/${name}/`)),
                ),
              },
              null,
              2,
            ),
          );
          const entries = Object.values(bundle)
            .filter((output) => output.type === "chunk" && output.isEntry)
            .map((output) => output.fileName);
          const initial = new Set<string>();
          function visit(name: string) {
            if (initial.has(name)) return;
            initial.add(name);
            const output = bundle[name];
            if (output?.type === "chunk") output.imports.forEach(visit);
          }
          entries.forEach(visit);
          const chunks = Object.values(bundle)
            .filter((output) => output.type === "chunk")
            .map((output) => ({
              file: output.fileName,
              bytes: Buffer.byteLength(output.code),
              gzipBytes: gzipSync(output.code).length,
              initial: initial.has(output.fileName),
              imports: output.imports,
              dynamicImports: output.dynamicImports,
            }));
          const initialModules = [...initial].flatMap((name) => {
            const output = bundle[name];
            return output?.type === "chunk" ? Object.keys(output.modules) : [];
          });
          writeFileSync(
            ".netlify/reports/client-bundle.json",
            JSON.stringify(
              {
                environment:
                  "production client build; static entry import graph, not network latency",
                entries,
                initialJsBytes: chunks
                  .filter((c) => c.initial)
                  .reduce((sum, c) => sum + c.bytes, 0),
                initialJsGzipBytes: chunks
                  .filter((c) => c.initial)
                  .reduce((sum, c) => sum + c.gzipBytes, 0),
                exportInInitialGraph: initialModules.some((id) =>
                  /attendance-export|node_modules[/\\]fflate/.test(id),
                ),
                chunks,
              },
              null,
              2,
            ),
          );
        },
      },
      {
        name: "sanicenter-local-api-guard",
        configureServer(server) {
          if (server.config.mode === "emulator") return;
          server.middlewares.use((req, res, next) => {
            const path = req.url?.split("?")[0];
            const workflow = path?.startsWith("/api/workflow");
            if (!workflow && !path?.startsWith("/api/local-health")) return next();
            res.writeHead(workflow ? 503 : 404, {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
            });
            res.end(
              JSON.stringify({
                ok: false,
                error:
                  "El modo normal permite iniciar sesión; el backend financiero está deshabilitado.",
              }),
            );
          });
        },
      },
    ],
    server: {
      watch: { ignored: ["**/playwright-report/**", "**/test-results/**", "**/*.log"] },
      proxy: {
        "/api/workflow": "http://127.0.0.1:8788",
        "/api/local-health": "http://127.0.0.1:8788",
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
