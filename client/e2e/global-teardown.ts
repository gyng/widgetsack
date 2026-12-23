import { rm } from 'node:fs/promises';

/** Delete the bundle this run was served from (playwright.config.ts picks a new folder per run). */
export default async function globalTeardown(): Promise<void> {
	if (process.env.E2E_OUT_DIR) await rm(process.env.E2E_OUT_DIR, { recursive: true, force: true });
}
