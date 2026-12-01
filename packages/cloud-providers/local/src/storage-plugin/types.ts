import { FastifyPluginOptions } from "fastify";

import { StorageTrigger } from "@cloudnux/core-cloud-provider";

export interface StoragePluginOptions extends FastifyPluginOptions {
    /**
     * URL prefix the buckets are served under (default "__storage"),
     * giving URLs of the form /<prefix>/<bucket>/<key>
     */
    prefix?: string;

    /**
     * Largest body accepted by an upload through a signed URL, in bytes
     * @default 524288000 (500 MB)
     */
    uploadBodyLimit?: number;
}

export type StorageTriggerMessage = {
    event: StorageTriggerRegistrationEntry["event"];
    bucket: string;
    key: string;
    size?: number;
    contentType?: string;
    attempts?: number;
    requestId?: string;
};
export type StorageTriggerResult = { status: "success" | "error" };
export type StorageTriggerHandler = (message: StorageTriggerMessage) => StorageTriggerResult | Promise<StorageTriggerResult>;

export type StorageTriggerRegistrationEntry = StorageTrigger["options"] & {
    handler: StorageTriggerHandler
}

// Storage triggers are stored in a record keyed by bucket name. Each bucket has an array of trigger registrations.
export type StorageTriggerRegistry = Record<string, StorageTriggerRegistrationEntry[]>;


export type StorageTriggerManager = {
    register: (params: StorageTriggerRegistrationEntry) => void;
    match: (bucket: string, key: string, event: StorageTriggerRegistrationEntry["event"]) => StorageTriggerRegistrationEntry[];
}

declare module 'fastify' {
    interface FastifyInstance {
        storageTriggers: StorageTriggerManager;
    }
}
