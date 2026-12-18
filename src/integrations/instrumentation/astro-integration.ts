import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";
import type { EnvironmentModuleNode } from "vite";

import { instrument, instrumentationPath } from "./instrument.ts";

/**
 * Runs instrumentation once the dev server is listening.
 *
 * The production counterpart is server/prod.ts. Both boot the server and then
 * call the same loopback endpoint, so dev and production share one startup
 * path — and `astro dev` keeps all of its CLI behaviour, which a custom dev
 * entry built on Astro's experimental JS API would give up.
 *
 * In dev, instrumentation runs again whenever a file in its module graph
 * changes. Astro's `astro:hmr-reload` plugin handles SSR updates by
 * invalidating modules in the runner and returning no updates, so no HMR event
 * (dispose, accept, beforeFullReload) ever reaches the running code: whatever
 * instrumentation started — the job queue worker — would keep running stale
 * modules until the dev server restarts. Re-entering through the endpoint loads
 * fresh modules; the started services must replace their previous instance.
 */
export function instrumentation(): AstroIntegration {
  let address: { host: string; port: number } | undefined;

  return {
    name: "instrumentation",
    hooks: {
      "astro:config:setup": ({ command, config, updateConfig }) => {
        if (command !== "dev") return;

        const pageFile = fileURLToPath(new URL(`./src/pages${instrumentationPath}.ts`, config.root));

        updateConfig({
          vite: {
            plugins: [
              {
                name: "instrumentation:rerun-on-change",
                hotUpdate({ modules }) {
                  if (this.environment.name !== "ssr" || !address) return;

                  const pending = [...modules];
                  const visited = new Set<EnvironmentModuleNode>();

                  for (let mod = pending.pop(); mod; mod = pending.pop()) {
                    if (visited.has(mod)) continue;
                    visited.add(mod);

                    if (mod.file === pageFile) {
                      // Not awaited: instrument() retries and logs its own
                      // failures. Its loopback request is served only after
                      // this hotUpdate pass — Astro's invalidation included —
                      // has finished.
                      void instrument(address.host, address.port);
                      return;
                    }

                    pending.push(...mod.importers);
                  }
                },
              },
            ],
          },
        });
      },
      // Not awaited: the hook runs on the dev server's startup path, and
      // instrument() already retries and logs its own failures.
      "astro:server:start": ({ address: serverAddress }) => {
        address = { host: serverAddress.address, port: serverAddress.port };
        void instrument(address.host, address.port);
      },
    },
  };
}
