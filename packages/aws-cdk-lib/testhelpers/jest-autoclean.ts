/**
 * A file designed to be used with Vitest's `setupFiles` option, to automatically clean temporary directories.
 *
 * This is an effective alternative to adding an `afterAll()` to every individual test file.
 */
import { CloudAssembly } from '../cx-api';

if (!process.env.CDK_NO_CLEAN_TESTS) {
  afterAll(CloudAssembly.cleanupTemporaryDirectories);
}
