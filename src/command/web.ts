// The preview functions that the platform provides.
export declare function listen(
    host: string,
    port: uint32,
    ready: owned<() => void>,
    failed: owned<(message: string) => void>,
    asked: owned<(request: uint32, method: string, address: string) => void>
): void;
export declare function sendText(request: uint32, status: uint32, kind: string, text: string): void;
export declare function sendFile(request: uint32, status: uint32, kind: string, path: string): void;
export declare function announce(): void;
export declare function follow(folder: string, changed: owned<(path: string) => void>): void;
export declare function later(milliseconds: uint32, action: owned<() => void>): void;
