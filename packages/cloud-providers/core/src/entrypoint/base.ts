export type HandlerType = "Http" | "Schedule" | "Event" | "WebSocket" | "Invoke" | "Storage";

export type BaseEntry<TTrigger> = {
    handler: string,
    trigger: TTrigger
}