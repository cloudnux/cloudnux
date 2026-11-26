import fs from "node:fs";
import path from "node:path";

import { Config } from "../types.js";

import {
    loadModuleTemplate,
    loadDevServerTemplate,
    locateModules,
    transformDevServer,
    devServerWatch,
    loadTriggerTemplate,
    transferTerraformModules
} from "../task-manager/index.js";
import { locateSourceEntry } from "../task-manager/tasks/locate-source-entry.js";
import { transformModule } from "../task-manager/tasks/transform-module.js";
import { transformTriggerTemplate } from "../task-manager/tasks/transform-trigger-template.js";
import { buildServer } from "../task-manager/tasks/build-server.js";


/** the `name` of the package.json in the directory the cli is invoked from */
function readPackageName(): string | undefined {
    try {
        return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8')).name;
    } catch {
        return undefined; // no (readable) package.json at cwd
    }
}

export const defaultConfig: Config = {
    namespace: readPackageName(),
    modulesPath: './packages/modules/**/entrypoint.json',
    cloudProvider: 'aws',
    workingDir: "./.nux",
    externalPackages: ["aws-sdk", "@aws-sdk/*"],
    environments: {
        develop: {
            port: 3000,
            // secrets of the local secrets service, next to .env (not in the disposable .nux folder)
            secretsFile: "./.secrets.json",
            // default debug port for Node.js inspector
            debugPort: 9229,
            moduleTemplatePath: "./templates/local/module.ts.ejs",
            devServerTemplatePath: "./templates/local/dev-server.ts.ejs",
            tasks: [
                { task: loadModuleTemplate },
                { task: loadDevServerTemplate },
                {
                    task: locateModules,
                    children: [
                        locateSourceEntry,
                        transformModule,
                    ]
                },
                { task: transformDevServer },
            ],
            watch: devServerWatch
        },
        production: {
            moduleTemplatePath: "./templates/cloud/entrypoint-build.ts.ejs",
            triggerTemplatePath: "./templates/cloud/entrypoint-triggers.tf.ejs",
            tasks: [
                { task: transferTerraformModules },
                { task: loadModuleTemplate },
                { task: loadTriggerTemplate },
                {
                    task: locateModules,
                    children: [
                        locateSourceEntry,
                        transformModule,
                        transformTriggerTemplate,
                        buildServer
                    ]
                }
            ]
        }

    }
}