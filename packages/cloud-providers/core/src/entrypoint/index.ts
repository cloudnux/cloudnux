import { HttpEntry } from "./http";
import { ScheduleEntry } from "./schedule";
import { EventEntry } from "./event";
import { WebSocketEntry } from "./websocket";
import { InvokeEntry } from "./invoke";
import { StorageEntry } from "./storage";

export * from "./base";
export * from "./http";
export * from "./schedule";
export * from "./event";
export * from "./websocket";
export * from "./invoke";
export * from "./storage";

export type Entry = HttpEntry | ScheduleEntry | EventEntry | WebSocketEntry | InvokeEntry | StorageEntry
export type Entrypoint = {
    entries: Record<string, Entry>
}