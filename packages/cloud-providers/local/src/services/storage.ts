import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import {
    encodeStorageKey,
    getService,
    LoggerService,
    SignedDownloadOptions,
    SignedUploadOptions,
    SignedUrl,
    StorageObjectCreated,
    StorageService,
    StorageWriteOptions,
    StorageWriteResult,
} from "@cloudnux/core-cloud-provider";
import { getStorageBaseUrl, signUpload } from "./storage-signing";
import { StorageTriggerManager, StorageTriggerRegistrationEntry, StorageTriggerMessage, StorageTriggerResult } from "../storage-plugin/types";
import { requireEnvDir } from "../utils/dirs";

let _manager: StorageTriggerManager | null = null;

/** Default lifetime of signed URLs, in seconds */
const DEFAULT_EXPIRES_IN = 300;

const MAX_STORAGE_TRIGGER_RETRIES = 3;
// Use fs.promises for async file operations
const { mkdir, writeFile, readFile, unlink, access, readdir, stat } = fs.promises;

/** Env var holding the absolute path of the local storage directory */
export const STORAGE_DIR_ENV = "DEV_CLOUD_STORAGE_BUCKET";

/** Suffix of the sidecar file holding a stored object's write options */
export const METADATA_SUFFIX = ".metadata.json";

export function setStorageTriggersManager(manager: StorageTriggerManager) {
    _manager = manager;
}

/**
 * Resolve the local storage directory.
 * There is no fallback: the dev server must set DEV_CLOUD_STORAGE_BUCKET
 * to an absolute path inside the environment folder.
 * @returns Absolute path of the storage directory
 */
export function getLocalStorageDir(): string {
    return requireEnvDir(STORAGE_DIR_ENV);
}

/**
 * Validate a bucket name so it maps to exactly one folder under the storage directory
 * @param bucket Bucket name
 */
export function assertValidBucket(bucket: string): void {
    if (!bucket) {
        throw new Error('Bucket name is required');
    }
    if (bucket === '.' || bucket === '..' || /[\\/]/.test(bucket)) {
        throw new Error(`Invalid bucket name: ${bucket}`);
    }
}

/**
 * The key an object is stored under: normalized, `/` separated, no leading `../`
 * (the same key write() reports back)
 * @param filePath Requested key
 */
function toStoredKey(filePath: string): string {
    const normalized = path.normalize(filePath).replace(/^(\.\.(\/|\\|$))+/, '');
    return path.join('/', normalized).slice(1).split(path.sep).join('/');
}

/**
 * Read the object-created message sent by a local storage notification rule
 * @param message Message body (object or JSON string)
 * @returns The created object, or null for any other message
 */
function parseLocalObjectCreated(message: unknown): StorageObjectCreated | null {
    let body: any = message;
    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            return null;
        }
    }
    if (!body || typeof body !== 'object') return null;
    if (typeof body.bucket !== 'string' || typeof body.key !== 'string') return null;
    return {
        bucket: body.bucket,
        key: body.key,
        size: body.size,
        contentType: body.contentType,
        eTag: body.eTag,
    };
}
// Pure function to calculate backoff delay
const calculateBackoffDelay = (attempts: number): number => {
    return Math.pow(2, attempts) * 100;
};

function scheduleStorageTriggerRetry(
    entry: StorageTriggerRegistrationEntry,
    message: StorageTriggerMessage,
    logger: LoggerService,
    info: { err?: unknown; result?: StorageTriggerResult }
): void {
    const attempts = (message.attempts ?? 0) + 1;
    logger.error({ message, ...info }, 'Storage trigger failed');

    if (attempts >= MAX_STORAGE_TRIGGER_RETRIES) {
        logger.error({ message }, 'Storage trigger exhausted retries, giving up');
        return;
    }

    const delayMs = calculateBackoffDelay(attempts);
    setTimeout(() => {
        invokeStorageTrigger(entry, { ...message, attempts }, logger);
    }, delayMs);
}

async function invokeStorageTrigger(
    entry: StorageTriggerRegistrationEntry,
    message: StorageTriggerMessage,
    logger: LoggerService
): Promise<void> {
    try {
        const result = await entry.handler(message);
        if (result.status === "error") {
            scheduleStorageTriggerRetry(entry, message, logger, { result });
        }
    } catch (err) {
        scheduleStorageTriggerRetry(entry, message, logger, { err });
    }
}

async function runStorageTrigger(matched: StorageTriggerRegistrationEntry[], message: StorageTriggerMessage, logger: LoggerService): Promise<void> {
    for (const entry of matched) {
        await invokeStorageTrigger(entry, message, logger);
    }
}
/**
 * Create a local storage service that uses the filesystem
 * @returns Local filesystem storage service implementation
 */
export function createLocalStorageService(): StorageService {
    const baseDir = getLocalStorageDir();
    const logger = getService<LoggerService>("logger");
    // Create base directory if it doesn't exist
    if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
    }

    /**
     * Ensures the directory for a file exists
     * @param filePath Path to the file
     */
    async function ensureDirectoryExists(filePath: string): Promise<void> {
        const directory = path.dirname(filePath);
        try {
            await access(directory);
        } catch {
            // Directory doesn't exist, create it
            await mkdir(directory, { recursive: true });
        }
    }

    /**
     * Get the full path to a file
     * @param bucket Bucket name (folder)
     * @param filePath Relative path within the storage
     * @returns Absolute file path
     */
    function getFullPath(bucket: string, filePath: string): string {
        // Normalize the path to prevent directory traversal
        const normalizedPath = path.normalize(filePath).replace(/^(\.\.(\/|\\|$))+/, '');
        const bucketPath = path.join(baseDir, bucket);

        // Create bucket directory if it doesn't exist
        if (!fs.existsSync(bucketPath)) {
            fs.mkdirSync(bucketPath, { recursive: true });
        }

        return path.join(bucketPath, normalizedPath);
    }

    /**
     * Write metadata for a file
     * @param filePath Path to the file
     * @param options File options
     */
    async function writeMetadata(filePath: string, options?: StorageWriteOptions): Promise<void> {
        if (!options) return;

        const metadataPath = `${filePath}${METADATA_SUFFIX}`;
        const metadata = {
            contentType: options.contentType,
            acl: options.acl,
            metadata: options.metadata,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        await writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');
    }

    return {
        /**
         * Read data from local filesystem
         * @param filePath Path to the file
         * @param bucket Bucket (folder) name
         * @returns Promise containing the file data
         */
        async read(filePath: string, bucket: string): Promise<Buffer> {
            assertValidBucket(bucket);

            const fullPath = getFullPath(bucket, filePath);

            try {
                return await readFile(fullPath);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                    throw new Error(`File not found: ${filePath} in bucket ${bucket}`);
                }
                throw error;
            }
        },

        /**
         * Write data to local filesystem
         * @param filePath Path where to store the file
         * @param data Data to write
         * @param bucket Bucket (folder) name
         * @param options Optional configuration for the write operation
         * @returns Promise resolving with the bucket, key and encoded key of the stored file
         */
        async write(filePath: string, data: Buffer | string, bucket: string, options?: StorageWriteOptions): Promise<StorageWriteResult> {
            assertValidBucket(bucket);

            const fullPath = getFullPath(bucket, filePath);

            // Ensure directory exists
            await ensureDirectoryExists(fullPath);

            // Write the file
            await writeFile(fullPath, data);

            // Write metadata if options are provided
            if (options) {
                await writeMetadata(fullPath, options);
            }

            const storedKey = toStoredKey(filePath);

            const matchedTriggers = _manager?.match(bucket, storedKey, "created");
            runStorageTrigger(matchedTriggers || [], {
                event: "created",
                bucket,
                key: storedKey,
                size: typeof data === 'string' ? Buffer.byteLength(data) : data.length,
                contentType: options?.contentType,
                requestId: randomUUID()
            }, logger);

            return {
                bucket,
                key: storedKey,
                encodedKey: encodeStorageKey(storedKey)
            };
        },

        /**
         * Delete file from local filesystem
         * @param filePath Path to the file to delete
         * @param bucket Bucket (folder) name
         * @returns Promise resolving when delete is complete
         */
        async delete(filePath: string, bucket: string): Promise<void> {
            assertValidBucket(bucket);

            const fullPath = getFullPath(bucket, filePath);
            const metadataPath = `${fullPath}${METADATA_SUFFIX}`;
            const storedKey = toStoredKey(filePath);
            try {
                await unlink(fullPath);

                const matchedTriggers = _manager?.match(bucket, storedKey, "removed");
                runStorageTrigger(matchedTriggers || [], {
                    event: "removed",
                    bucket,
                    key: storedKey,
                    requestId: randomUUID()
                }, logger);

                // Try to delete metadata file if it exists
                try {
                    await unlink(metadataPath);
                } catch (error) {
                    // Ignore error if metadata file doesn't exist
                    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                        logger.warn({ error }, 'Error deleting metadata file:');
                    }
                }
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                    throw new Error(`File not found: ${filePath} in bucket ${bucket}`);
                }
                throw error;
            }
        },

        /**
         * Check whether a file exists in the local filesystem
         * @param filePath Path to the file
         * @param bucket Bucket (folder) name
         * @returns Promise resolving to true if the key exists, false otherwise
         */
        async exists(filePath: string, bucket: string): Promise<boolean> {
            assertValidBucket(bucket);

            try {
                const info = await stat(getFullPath(bucket, filePath));
                return info.isFile();
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                    return false;
                }
                throw error;
            }
        },

        /**
         * Signed PUT URL to the storage plugin (PUT /__storage/<bucket>/<key>).
         * Content type, size and If-None-Match are part of the signature,
         * checked by the plugin like S3 checks a presigned URL.
         */
        async createUploadUrl(filePath: string, bucket: string, options: SignedUploadOptions): Promise<SignedUrl> {
            assertValidBucket(bucket);
            if (!options?.contentType) {
                throw new Error('contentType is required for an upload URL');
            }

            const key = toStoredKey(filePath);
            const expiresIn = options.expiresIn ?? DEFAULT_EXPIRES_IN;
            const expires = Math.floor(Date.now() / 1000) + expiresIn;
            const ifNoneMatch = !(options.overwrite ?? false);

            const query = signUpload({
                bucket,
                key,
                expires,
                contentType: options.contentType,
                contentLength: options.contentLength,
                ifNoneMatch,
            });

            const headers: Record<string, string> = { 'content-type': options.contentType };
            if (ifNoneMatch) headers['if-none-match'] = '*';

            return {
                url: `${getStorageBaseUrl()}/${encodeURIComponent(bucket)}/${encodeStorageKey(key)}?${query.toString()}`,
                method: 'PUT',
                headers,
                expiresAt: new Date(expires * 1000),
                bucket,
                key,
            };
        },

        /**
         * Download URL of the storage plugin. The dev server ignores access
         * control, so the URL is not signed and does not expire.
         */
        async createDownloadUrl(filePath: string, bucket: string, options?: SignedDownloadOptions): Promise<SignedUrl> {
            assertValidBucket(bucket);
            const key = toStoredKey(filePath);
            const expiresIn = options?.expiresIn ?? DEFAULT_EXPIRES_IN;

            return {
                url: `${getStorageBaseUrl()}/${encodeURIComponent(bucket)}/${encodeStorageKey(key)}`,
                method: 'GET',
                headers: {},
                expiresAt: new Date(Date.now() + expiresIn * 1000),
                bucket,
                key,
            };
        },

        parseObjectCreated(message: unknown): StorageObjectCreated | null {
            return parseLocalObjectCreated(message);
        }
    };
}

// ---------------------------------------------------------------------------
// Read-only helpers for the dev console - read straight off disk each call,
// since the storage directory is the only store.
// ---------------------------------------------------------------------------

export interface StorageBucketInfo {
    name: string;
}

export interface StorageObjectInfo {
    /** Key as stored, `/` separated, not encoded */
    key: string;
    /** Key encoded per segment, ready to append to a base URL */
    encodedKey: string;
    size: number;
    lastModified: string;
    contentType?: string;
}

/**
 * List the buckets (top-level folders) in the local storage directory
 */
export async function listStorageBuckets(): Promise<StorageBucketInfo[]> {
    const baseDir = getLocalStorageDir();
    try {
        const entries = await readdir(baseDir, { withFileTypes: true });
        return entries
            .filter(e => e.isDirectory())
            .map(e => ({ name: e.name }))
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
}

/**
 * Read the content type recorded in an object's metadata sidecar, if any
 * @param fullPath Absolute path of the stored object
 */
export async function readStoredContentType(fullPath: string): Promise<string | undefined> {
    try {
        const raw = await readFile(`${fullPath}${METADATA_SUFFIX}`, 'utf8');
        return JSON.parse(raw).contentType || undefined;
    } catch {
        return undefined;
    }
}

/**
 * List every object in a bucket recursively (S3-style flat keys), skipping metadata sidecars
 * @param bucket Bucket name
 * @returns Objects sorted by key, or undefined if the bucket does not exist
 */
export async function listStorageObjects(bucket: string): Promise<StorageObjectInfo[] | undefined> {
    assertValidBucket(bucket);
    const bucketPath = path.join(getLocalStorageDir(), bucket);
    if (!fs.existsSync(bucketPath)) return undefined;

    const objects: StorageObjectInfo[] = [];

    async function walk(dir: string): Promise<void> {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                await walk(fullPath);
            } else if (entry.isFile() && !entry.name.endsWith(METADATA_SUFFIX)) {
                const info = await stat(fullPath);
                const key = path.relative(bucketPath, fullPath).split(path.sep).join('/');
                objects.push({
                    key,
                    encodedKey: encodeStorageKey(key),
                    size: info.size,
                    lastModified: info.mtime.toISOString(),
                    contentType: await readStoredContentType(fullPath),
                });
            }
        }
    }

    await walk(bucketPath);
    return objects.sort((a, b) => a.key.localeCompare(b.key));
}
