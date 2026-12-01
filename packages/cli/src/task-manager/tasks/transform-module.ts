import fs from "node:fs/promises";
import path from "node:path";

import { Task } from "../../types.js";
import { loadEntrypoint } from "../load-entrypoint.js";
import { buildServiceOverrides } from "../build-service-overrides.js";
import { buildHookImports } from "../build-hooks.js";

const helpers = {
    $$convertRouteParamstoFastifyRouteTemplate: (route: string) => {
        return route.replace(/{(.*?)}/g, (sub) => ":" + sub.slice(1, -1))
    },
    /**
     * A storage entry's handler is either a module path invoked directly, or
     * a "queue:name" / "topic:name" target forwarded to the event broker with
     * no user function involved. Any other colon is a typo of one of those
     * two schemes, not a valid module path, so it fails the build rather than
     * a later "module not found" at runtime.
     */
    $$parseStorageHandler: (handler: string, entryName: string) => {
        const colonIndex = handler.indexOf(":");
        if (colonIndex === -1) {
            return { kind: "function" as const, name: handler };
        }
        const scheme = handler.slice(0, colonIndex);
        const name = handler.slice(colonIndex + 1);
        if (scheme !== "queue" && scheme !== "topic") {
            throw new Error(`Entry "${entryName}": unknown storage target scheme "${scheme}:" in handler "${handler}". Expected "queue:<name>" or "topic:<name>".`);
        }
        if (!name) {
            throw new Error(`Entry "${entryName}": storage target "${handler}" is missing a name after "${scheme}:".`);
        }
        return { kind: scheme as "queue" | "topic", name };
    }
}

export const transformModule: Task = {
    title: ({ moduleName }) => `Transform module ${moduleName}`,
    skip: () => false,
    action: async (params) => {
        const { workingDir, moduleName, entrypointPath, source, moduleTemplateFunc, services, hooks } = params;
        const entrypoint = await loadEntrypoint(entrypointPath);
        const rendered = moduleTemplateFunc({
            source: (process.platform === "win32") ? source.replace(/\\/g, "/") : source,
            module: moduleName,
            serviceOverrides: buildServiceOverrides(services),
            hooks: buildHookImports(hooks),
            ...entrypoint,
            ...helpers
        });

        // if folder does not exist, create it
        const moduleDir = path.join(workingDir, moduleName);
        await fs.mkdir(moduleDir, { recursive: true });
        await fs.writeFile(path.join(moduleDir, `index.ts`), rendered, "utf-8");
        return {
            moduleDir
        }
    }
}