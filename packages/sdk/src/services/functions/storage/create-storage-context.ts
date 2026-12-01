import { StorageFunctionContext, StorageRequest, StorageResponse, LoggerService } from "@cloudnux/core-cloud-provider";

export function createStorageContext(request: StorageRequest, logger: LoggerService): StorageFunctionContext {
    const response: StorageResponse = {
        status: "error",
        body: null as any
    };

    return {
        type: "Storage",
        request,
        response,
        logger,
        success: (body?: any) => {
            response.status = "success";
            response.body = body;
        },

        error: (body?: any) => {
            response.status = "error";
            response.body = body;
        },
        serverError(err: Error) {
            response.status = "error";
            response.body = err;
        },
        notFound: (body?: any) => {
            response.status = "error";
            response.body = body;
        }
    }
}