import { StorageFunctionContext } from "@cloudnux/core-cloud-provider";

import { cloudFunctions } from "../cloud-functions";
import { cloudLogger } from "../../logger";
import { createStorageContext } from "./create-storage-context";

type Handler = (context: StorageFunctionContext) => Promise<void> | void;

export async function storageHandler(handler: Handler, ...args: any[]) {
    const log = cloudLogger();
    try {
        log.debug({ args }, "Executing Storage handler with args");
        //TODO: handle the attempts here via try when error
        const [storageRequest] = cloudFunctions().createStorageRequest(...args);
        log.setBindings({ reqId: storageRequest.requestId ?? "", module: storageRequest.moduleName ?? "" });
        log.debug({
            request: storageRequest,
        }, "Created Storage request ");
        const context = createStorageContext(storageRequest, log);
        await handler(context);
        log.debug({ response: context.response }, "Storage Handler executed successfully, building response");
        return cloudFunctions().buildStorageResponse(context);
    }
    catch (error) {
        // Log the error and re-throw it for further handling
        log.error({ error }, "Error in Storage handler");
        throw error;
    }
}