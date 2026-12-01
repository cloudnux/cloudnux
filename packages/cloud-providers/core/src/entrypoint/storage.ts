import { BaseEntry } from "./base"

export type StorageTrigger = {
    type: "storage",
    options: {
        bucket: string,
        event: "created" | "removed",
        prefix?: string
        suffix?: string
    }
}

export type StorageEntry = BaseEntry<StorageTrigger>