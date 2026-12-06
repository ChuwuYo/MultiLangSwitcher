// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../src/shared/storage-keys.js";

const AI_CONFIG_KEY = STORAGE_KEYS.AI_DIAGNOSIS_CONFIG;
const AI_SESSION_KEY = `${STORAGE_KEYS.AI_DIAGNOSIS_CONFIG}_sessionKeys`;

const setupDom = () => {
	document.body.innerHTML = `
		<select id="aiProviderSelect">
			<option value="openrouter" selected>OpenRouter</option>
		</select>
		<div id="aiProviderDescription"></div>
		<input id="aiBaseUrlInput" value="https://openrouter.ai/api/v1" />
		<input id="aiApiKeyInput" value="sk-secret-123" />
		<button id="aiApiKeyToggle" type="button"></button>
		<input id="aiModelInput" value="openai/gpt-4.1-mini" />
		<input id="aiSessionOnlyKey" type="checkbox" />
		<input id="aiSanitizeSnapshot" type="checkbox" checked />
		<div id="aiConfigHint"></div>
	`;
};

beforeEach(() => {
	vi.resetModules();
	setupDom();
});

afterEach(() => {
	document.body.innerHTML = "";
	globalThis.chrome = undefined;
	vi.restoreAllMocks();
});

describe("ai-config write queue & error surfacing", () => {
	it("serializes persistAIConfig and clearAllStoredAPIKeys so slow persist cannot resurrect keys", async () => {
		const localStore = {};
		const sessionStore = {};
		let releaseFirstWrite;
		let notifyFirstWriteStarted;
		const firstWriteStarted = new Promise((resolve) => {
			notifyFirstWriteStarted = resolve;
		});
		let localSetCalls = 0;

		globalThis.chrome = {
			storage: {
				local: {
					get: vi.fn(async () => ({ ...localStore })),
					set: vi.fn(async (data) => {
						localSetCalls++;
						if (localSetCalls === 1) {
							notifyFirstWriteStarted();
							await new Promise((resolve) => {
								releaseFirstWrite = resolve;
							});
						}
						Object.assign(localStore, data);
					}),
				},
				session: {
					get: vi.fn(async () => ({ ...sessionStore })),
					set: vi.fn(async (data) => Object.assign(sessionStore, data)),
					remove: vi.fn(async (key) => {
						delete sessionStore[key];
					}),
				},
			},
			runtime: {
				getManifest: () => ({ version: "2.2.6" }),
			},
		};

		const { clearAllStoredAPIKeys, persistAIConfig } = await import("../src/detect/ai-config.js");

		document.getElementById("aiSessionOnlyKey").checked = true;
		const persistPromise = persistAIConfig();
		const clearPromise = clearAllStoredAPIKeys();

		await firstWriteStarted;
		releaseFirstWrite();
		await Promise.all([persistPromise, clearPromise]);

		expect(localStore[AI_CONFIG_KEY].providers.openrouter.apiKey).toBe("");
		expect(chrome.storage.session.set).toHaveBeenCalledWith({
			[AI_SESSION_KEY]: { openrouter: "sk-secret-123" },
		});
		expect(sessionStore[AI_SESSION_KEY]).toBeUndefined();
		expect(document.getElementById("aiApiKeyInput").value).toBe("");
	});

	it("keeps API keys in local storage when session-only storage is disabled", async () => {
		const localStore = {};
		const sessionStore = {};
		globalThis.chrome = {
			storage: {
				local: {
					get: vi.fn(async () => ({ ...localStore })),
					set: vi.fn(async (data) => Object.assign(localStore, data)),
				},
				session: {
					get: vi.fn(async () => ({ ...sessionStore })),
					set: vi.fn(async (data) => Object.assign(sessionStore, data)),
					remove: vi.fn(async (key) => {
						delete sessionStore[key];
					}),
				},
			},
		};

		const { persistAIConfig } = await import("../src/detect/ai-config.js");
		document.getElementById("aiSessionOnlyKey").checked = false;
		await persistAIConfig();

		expect(localStore[AI_CONFIG_KEY].providers.openrouter.apiKey).toBe("sk-secret-123");
		expect(chrome.storage.session.set).not.toHaveBeenCalled();
		expect(chrome.storage.session.remove).toHaveBeenCalledWith(AI_SESSION_KEY);
		expect(sessionStore[AI_SESSION_KEY]).toBeUndefined();
	});

	it.each(["local.set", "session.remove"])(
		"surfaces danger hint ai_keys_clear_failed when %s rejects",
		async (rejectionTarget) => {
			vi.spyOn(console, "warn").mockImplementation(() => {});
			globalThis.chrome = {
				storage: {
					local: {
						get: vi.fn(async () => ({})),
						set: vi.fn(async () => {
							if (rejectionTarget === "local.set") throw new Error("local write failed");
						}),
					},
					session: {
						get: vi.fn(async () => ({})),
						set: vi.fn(async () => {}),
						remove: vi.fn(async () => {
							if (rejectionTarget === "session.remove") throw new Error("session remove failed");
						}),
					},
				},
			};

			const { clearAllStoredAPIKeys } = await import("../src/detect/ai-config.js");
			await clearAllStoredAPIKeys();

			const hintEl = document.getElementById("aiConfigHint");
			expect(hintEl.dataset.i18nKey).toBe("ai_keys_clear_failed");
			expect(hintEl.classList.contains("text-danger")).toBe(true);
		},
	);

	it("surfaces danger hint ai_config_save_failed when provider change persistence rejects", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		globalThis.chrome = {
			storage: {
				local: {
					get: vi.fn(async () => ({})),
					set: vi.fn(async () => {
						throw new Error("QUOTA_BYTES exceeded");
					}),
				},
				session: {
					get: vi.fn(async () => ({})),
					set: vi.fn(async () => {}),
					remove: vi.fn(async () => {}),
				},
			},
		};

		const { handleProviderChange, loadAIConfig } = await import("../src/detect/ai-config.js");
		await loadAIConfig();
		await handleProviderChange();

		const hintEl = document.getElementById("aiConfigHint");
		expect(hintEl.dataset.i18nKey).toBe("ai_config_save_failed");
		expect(hintEl.classList.contains("text-danger")).toBe(true);
	});

	it("surfaces danger hint ai_config_save_failed when storage write rejects", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		globalThis.chrome = {
			storage: {
				local: {
					get: vi.fn(async () => ({})),
					set: vi.fn(async () => {
						throw new Error("QUOTA_BYTES exceeded");
					}),
				},
				session: {
					get: vi.fn(async () => ({})),
					set: vi.fn(async () => {}),
					remove: vi.fn(async () => {}),
				},
			},
			runtime: {
				getManifest: () => ({ version: "2.2.6" }),
			},
		};

		const { persistAIConfig } = await import("../src/detect/ai-config.js");
		await persistAIConfig();

		const hintEl = document.getElementById("aiConfigHint");
		expect(hintEl.dataset.i18nKey).toBe("ai_config_save_failed");
		expect(hintEl.classList.contains("text-danger")).toBe(true);
		expect(warnSpy).toHaveBeenCalled();
	});
});
