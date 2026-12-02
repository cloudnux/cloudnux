import { beforeAll, afterAll } from 'vitest';
import { LoggerService, registerService } from '@cloudnux/core-cloud-provider';

import { createLocalLoggerService } from '../services/logger';
import { createLocalStorageService } from '../services/storage';

// Tests construct services (createLocalStorageService, createLocalLocationService,
// ...) directly, bypassing the @cloudnux/sdk useCloudProvider() bootstrap that
// normally registers "logger" into the cloud-container. Register it here the same
// way @cloudnux/sdk's cloudLogger() does - a memoized singleton factory, not the
// raw provider factory - so any service's `getService<LoggerService>("logger")`
// call resolves in tests too, under the same contract production relies on.
let _logger: LoggerService | null = null;
registerService('logger', () => {
  if (!_logger) {
    _logger = createLocalLoggerService();
  }
  return _logger;
});

// Same reasoning as "logger" above: storage-plugin's upload route resolves the
// storage service via getService<StorageService>("storage") (see plugin.ts),
// not by constructing its own - so tests need it registered here too, or that
// call throws "Service of kind storage is not registered." Unlike logger, this
// one is NOT memoized: createLocalStorageService() reads DEV_CLOUD_STORAGE_BUCKET
// at construction time, and each storage test points that env var at its own
// temp dir in beforeEach, so caching a single instance across tests would pin
// every test after the first to whichever temp dir happened to be set when the
// cache was filled. A fresh instance per call is still correct here (not just
// a workaround) because the trigger registry this fix was about lives in a
// module-level variable in services/storage.ts, shared by every instance
// regardless of memoization - see the storage-plugin bug memory.
registerService('storage', () => createLocalStorageService());

// Store original console methods
const originalConsole = {
  log: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error,
};

// Silence console output during tests
beforeAll(() => {
  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  // Keep error logs for debugging test failures
  // console.error = () => {};
});

// Restore console after tests
afterAll(() => {
  console.log = originalConsole.log;
  console.info = originalConsole.info;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
});
