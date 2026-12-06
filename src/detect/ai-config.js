import { AIChatClient } from "../shared/ai-chat-client.js";
import { AIProviderPresetOrder, AIProviderPresets, AIProviderPresetUtils } from "../shared/ai-provider-presets.js";
import { STORAGE_KEYS } from "../shared/storage-keys.js";
import { getAiElements, setAIConfigHint, translate } from "./ai-shared.js";

const AI_CONFIG_STORAGE_KEY = STORAGE_KEYS.AI_DIAGNOSIS_CONFIG;
const AI_SESSION_KEYS_STORAGE_KEY = `${STORAGE_KEYS.AI_DIAGNOSIS_CONFIG}_sessionKeys`;
const DEFAULT_PROVIDER_KEY = "openrouter";
const AI_PROVIDER_PRESETS = AIProviderPresets || {};
const AI_PROVIDER_PRESET_ORDER = AIProviderPresetOrder || Object.keys(AI_PROVIDER_PRESETS);
let aiConfigStore = {
	selectedProvider: DEFAULT_PROVIDER_KEY,
	sessionOnlyKeys: false,
	sanitizeSnapshot: true,
	/** @type {Record<string, any>} */
	providers: {},
};
let configWriteQueue = Promise.resolve();

/**
 * @template T
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
const enqueueConfigWrite = (fn) => {
	const task = configWriteQueue.then(fn, fn);
	configWriteQueue = task.then(
		() => undefined,
		() => undefined,
	);
	return task;
};

const getProviderPreset = (providerKey) =>
	AI_PROVIDER_PRESETS[providerKey] || AI_PROVIDER_PRESETS[DEFAULT_PROVIDER_KEY] || {};

export const ensureProviderOptions = (providerSelect) => {
	if (!providerSelect || providerSelect.options.length > 0) {
		return;
	}

	AIProviderPresetUtils?.populateSelectOptions?.(providerSelect, translate);
};

/**
 * @param {Record<string, any>} [config={}]
 */
const normalizeConfig = (config = {}) => {
	const provider = AI_PROVIDER_PRESETS[config.provider] ? config.provider : DEFAULT_PROVIDER_KEY;
	const preset = getProviderPreset(provider);

	return {
		provider,
		baseUrl: typeof config.baseUrl === "string" && config.baseUrl.trim() ? config.baseUrl.trim() : preset.baseUrl || "",
		apiKey: typeof config.apiKey === "string" && config.apiKey.trim() ? config.apiKey.trim() : "",
		model: typeof config.model === "string" && config.model.trim() ? config.model.trim() : preset.model || "",
		authHeader:
			typeof config.authHeader === "string" && config.authHeader.trim()
				? config.authHeader.trim()
				: preset.authHeader || "Authorization",
		updatedAt: config.updatedAt || 0,
	};
};

/**
 * @param {Record<string, any> | null} [storedConfig=null]
 */
const normalizeConfigStore = (storedConfig = null) => {
	const normalizedStore = {
		selectedProvider: DEFAULT_PROVIDER_KEY,
		sessionOnlyKeys: Boolean(storedConfig?.sessionOnlyKeys),
		sanitizeSnapshot: storedConfig?.sanitizeSnapshot !== false,
		/** @type {Record<string, any>} */
		providers: {},
	};

	AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
		normalizedStore.providers[providerKey] = normalizeConfig({
			provider: providerKey,
		});
	});

	if (storedConfig?.providers && typeof storedConfig.providers === "object") {
		AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
			normalizedStore.providers[providerKey] = normalizeConfig({
				provider: providerKey,
				...(storedConfig.providers[providerKey] || {}),
			});
		});
		normalizedStore.selectedProvider = AI_PROVIDER_PRESETS[storedConfig.selectedProvider]
			? storedConfig.selectedProvider
			: DEFAULT_PROVIDER_KEY;
		return normalizedStore;
	}

	if (storedConfig && typeof storedConfig === "object") {
		const legacyProvider = guessProviderFromConfig(storedConfig);
		normalizedStore.providers[legacyProvider] = normalizeConfig({
			provider: legacyProvider,
			...storedConfig,
		});
		normalizedStore.selectedProvider = legacyProvider;
	}

	return normalizedStore;
};

const getStoredProviderConfig = (providerKey) =>
	aiConfigStore.providers[providerKey] || normalizeConfig({ provider: providerKey });

const serializeConfigStore = ({ stripApiKeys = Boolean(aiConfigStore.sessionOnlyKeys) } = {}) => {
	const providers = {};
	AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
		const providerConfig = getStoredProviderConfig(providerKey);
		providers[providerKey] = {
			provider: providerKey,
			baseUrl: providerConfig.baseUrl,
			apiKey: stripApiKeys ? "" : providerConfig.apiKey,
			model: providerConfig.model,
			authHeader: providerConfig.authHeader,
			updatedAt: providerConfig.updatedAt || 0,
		};
	});

	return {
		selectedProvider: aiConfigStore.selectedProvider || DEFAULT_PROVIDER_KEY,
		sessionOnlyKeys: Boolean(aiConfigStore.sessionOnlyKeys),
		sanitizeSnapshot: aiConfigStore.sanitizeSnapshot !== false,
		providers,
	};
};

const serializeSessionKeys = () => {
	const keys = {};
	AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
		const key = getStoredProviderConfig(providerKey).apiKey;
		if (key) keys[providerKey] = key;
	});
	return keys;
};

export const readAIConfigFromInputs = (providerOverride = "") => {
	const elements = getAiElements();
	const provider = providerOverride || elements.providerSelect?.value || DEFAULT_PROVIDER_KEY;
	const preset = getProviderPreset(provider);

	return normalizeConfig({
		provider,
		baseUrl: elements.baseUrlInput?.value || "",
		apiKey: elements.apiKeyInput?.value || "",
		model: elements.modelInput?.value || "",
		authHeader: preset.authHeader || "Authorization",
	});
};

const fillAIConfigInputs = (config) => {
	const elements = getAiElements();
	const normalized = normalizeConfig(config);

	ensureProviderOptions(elements.providerSelect);
	if (elements.providerSelect) {
		elements.providerSelect.value = normalized.provider;
	}
	if (elements.baseUrlInput) {
		elements.baseUrlInput.value = normalized.baseUrl;
	}
	if (elements.apiKeyInput) {
		elements.apiKeyInput.value = normalized.apiKey;
		elements.apiKeyInput.type = "password";
	}
	if (elements.modelInput) {
		elements.modelInput.value = normalized.model;
	}
	if (elements.apiKeyToggle) {
		elements.apiKeyToggle.textContent = translate("ai_api_key_toggle_show");
	}

	updateAIProviderDescription(normalized.provider);
	return normalized;
};

const updateAIProviderDescription = (providerKey) => {
	const { providerDescription } = getAiElements();
	if (!providerDescription) {
		return;
	}

	const preset = getProviderPreset(providerKey);
	providerDescription.textContent = preset.descriptionKey ? translate(preset.descriptionKey) : "";
};

/**
 * @param {Record<string, any>} [config={}]
 */
const guessProviderFromConfig = (config = {}) => {
	const baseUrl = String(config.baseUrl || "")
		.trim()
		.toLowerCase();
	if (!baseUrl) {
		return DEFAULT_PROVIDER_KEY;
	}

	const directMatch = AI_PROVIDER_PRESET_ORDER.find((providerKey) => {
		const presetBaseUrl = String(getProviderPreset(providerKey).baseUrl || "")
			.trim()
			.toLowerCase();
		return presetBaseUrl && baseUrl.startsWith(presetBaseUrl);
	});

	return directMatch || config.provider || DEFAULT_PROVIDER_KEY;
};

export const validateAIConfig = (config) => {
	if (!config.baseUrl || !config.apiKey || !config.model) {
		return { valid: false, messageKey: "ai_config_incomplete" };
	}

	if (String(config.baseUrl).includes("YOUR-RESOURCE-NAME")) {
		return { valid: false, messageKey: "ai_config_replace_template" };
	}

	const endpointStatus = AIChatClient.checkEndpointSecurity(config.baseUrl);
	if (endpointStatus === "invalid") {
		return { valid: false, messageKey: "ai_config_invalid_url" };
	}
	if (endpointStatus === "insecure") {
		return { valid: false, messageKey: "ai_config_insecure_url" };
	}

	return { valid: true, messageKey: "ai_config_ready" };
};

export const persistAIConfig = async () => {
	const elements = getAiElements();
	const config = readAIConfigFromInputs();
	aiConfigStore.selectedProvider = config.provider;
	if (elements.sessionOnlyKeyCheckbox) {
		aiConfigStore.sessionOnlyKeys = Boolean(elements.sessionOnlyKeyCheckbox.checked);
	}
	if (elements.sanitizeSnapshotCheckbox) {
		aiConfigStore.sanitizeSnapshot = Boolean(elements.sanitizeSnapshotCheckbox.checked);
	}
	aiConfigStore.providers[config.provider] = {
		...config,
		updatedAt: Date.now(),
	};
	const validation = validateAIConfig(config);
	const storedConfig = serializeConfigStore({ stripApiKeys: aiConfigStore.sessionOnlyKeys });
	const sessionOnlyKeys = aiConfigStore.sessionOnlyKeys;
	const sessionKeys = sessionOnlyKeys ? serializeSessionKeys() : null;

	let saveOk = true;
	try {
		await enqueueConfigWrite(async () => {
			await chrome.storage.local.set({ [AI_CONFIG_STORAGE_KEY]: storedConfig });
			if (chrome.storage?.session) {
				if (sessionOnlyKeys) {
					await chrome.storage.session.set({ [AI_SESSION_KEYS_STORAGE_KEY]: sessionKeys || {} });
				} else {
					await chrome.storage.session.remove(AI_SESSION_KEYS_STORAGE_KEY);
				}
			}
		});
	} catch (error) {
		saveOk = false;
		console.warn("Failed to persist AI config:", error);
	}

	if (!saveOk) {
		setAIConfigHint("ai_config_save_failed", "danger");
	} else {
		setAIConfigHint(validation.messageKey, validation.valid ? "success" : "warning");
	}
	return config;
};

export const clearAllStoredAPIKeys = async () => {
	const elements = getAiElements();
	AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
		const current = getStoredProviderConfig(providerKey);
		aiConfigStore.providers[providerKey] = { ...current, apiKey: "", updatedAt: Date.now() };
	});
	if (elements.apiKeyInput) {
		elements.apiKeyInput.value = "";
	}
	let localOk = true;
	let sessionOk = true;
	await enqueueConfigWrite(async () => {
		const clearedConfig = serializeConfigStore({ stripApiKeys: true });
		try {
			await chrome.storage.local.set({ [AI_CONFIG_STORAGE_KEY]: clearedConfig });
		} catch (error) {
			localOk = false;
			console.warn("Failed to clear local AI keys:", error);
		}
		if (chrome.storage?.session) {
			try {
				await chrome.storage.session.remove(AI_SESSION_KEYS_STORAGE_KEY);
			} catch (error) {
				sessionOk = false;
				console.warn("Failed to clear session AI keys:", error);
			}
		}
	});
	if (localOk && sessionOk) {
		setAIConfigHint("ai_keys_cleared", "success");
	} else {
		setAIConfigHint("ai_keys_clear_failed", "danger");
	}
};

export const loadAIConfig = async () => {
	/** @type {Record<string, any> | null} */
	let storedConfig = null;
	/** @type {Record<string, any> | null} */
	let sessionKeys = null;
	try {
		const result = await chrome.storage.local.get(AI_CONFIG_STORAGE_KEY);
		storedConfig = result?.[AI_CONFIG_STORAGE_KEY] || null;
		if (chrome.storage?.session) {
			const sessionResult = await chrome.storage.session.get(AI_SESSION_KEYS_STORAGE_KEY);
			sessionKeys = sessionResult?.[AI_SESSION_KEYS_STORAGE_KEY] || null;
		}
	} catch (error) {
		console.warn("Failed to load AI config:", error);
	}

	aiConfigStore = normalizeConfigStore(storedConfig);
	if (aiConfigStore.sessionOnlyKeys && sessionKeys && typeof sessionKeys === "object") {
		AI_PROVIDER_PRESET_ORDER.forEach((providerKey) => {
			if (typeof sessionKeys[providerKey] === "string" && sessionKeys[providerKey].trim()) {
				aiConfigStore.providers[providerKey].apiKey = sessionKeys[providerKey].trim();
			}
		});
	}
	const elements = getAiElements();
	if (elements.sessionOnlyKeyCheckbox) {
		elements.sessionOnlyKeyCheckbox.checked = Boolean(aiConfigStore.sessionOnlyKeys);
	}
	if (elements.sanitizeSnapshotCheckbox) {
		elements.sanitizeSnapshotCheckbox.checked = aiConfigStore.sanitizeSnapshot !== false;
	}
	const normalized = getStoredProviderConfig(aiConfigStore.selectedProvider);

	fillAIConfigInputs(normalized);
	const validation = validateAIConfig(normalized);
	setAIConfigHint(validation.messageKey, validation.valid ? "success" : "warning");
	return normalized;
};

export const handleProviderChange = async () => {
	const elements = getAiElements();
	const previousProvider = aiConfigStore.selectedProvider || DEFAULT_PROVIDER_KEY;
	const nextProvider = elements.providerSelect?.value || DEFAULT_PROVIDER_KEY;

	aiConfigStore.providers[previousProvider] = {
		...readAIConfigFromInputs(previousProvider),
		updatedAt: Date.now(),
	};
	aiConfigStore.selectedProvider = nextProvider;

	fillAIConfigInputs(getStoredProviderConfig(nextProvider));
	const validation = validateAIConfig(getStoredProviderConfig(nextProvider));
	setAIConfigHint(validation.messageKey, validation.valid ? "success" : "warning");

	const storedConfig = serializeConfigStore({ stripApiKeys: aiConfigStore.sessionOnlyKeys });
	const sessionOnlyKeys = aiConfigStore.sessionOnlyKeys;
	const sessionKeys = sessionOnlyKeys ? serializeSessionKeys() : null;

	try {
		await enqueueConfigWrite(async () => {
			await chrome.storage.local.set({ [AI_CONFIG_STORAGE_KEY]: storedConfig });
			if (chrome.storage?.session && sessionOnlyKeys) {
				await chrome.storage.session.set({ [AI_SESSION_KEYS_STORAGE_KEY]: sessionKeys || {} });
			}
		});
	} catch (error) {
		console.warn("Failed to persist AI config:", error);
		setAIConfigHint("ai_config_save_failed", "danger");
	}

	updateAIProviderDescription(nextProvider);
};

export const isSanitizeSnapshotEnabled = () => aiConfigStore.sanitizeSnapshot !== false;

export const handleApiKeyToggle = () => {
	const { apiKeyInput, apiKeyToggle } = getAiElements();
	if (!apiKeyInput || !apiKeyToggle) {
		return;
	}

	const nextVisible = apiKeyInput.type === "password";
	apiKeyInput.type = nextVisible ? "text" : "password";
	apiKeyToggle.textContent = translate(nextVisible ? "ai_api_key_toggle_hide" : "ai_api_key_toggle_show");
};
