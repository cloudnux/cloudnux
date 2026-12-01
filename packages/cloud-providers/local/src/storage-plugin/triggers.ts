import { StorageTriggerRegistry, StorageTriggerRegistrationEntry } from "./types";

export function registerStorageTrigger(registry: StorageTriggerRegistry, registration: StorageTriggerRegistrationEntry) {
    if (!registry[registration.bucket]) {
        registry[registration.bucket] = [];
    }
    registry[registration.bucket].push(registration);
}


export function matchStorageTriggers(registry: StorageTriggerRegistry, bucket: string, key: string, event: StorageTriggerRegistrationEntry["event"]) {
    const registrations = registry[bucket];
    if (!registrations) {
        return [];
    }
    return registrations.filter(registration => {
        if (registration.event !== event) {
            return false;
        }
        if (registration.prefix && !key.startsWith(registration.prefix)) {
            return false;
        }
        if (registration.suffix && !key.endsWith(registration.suffix)) {
            return false;
        }
        return true;
    });
}