import { DetectPageContext } from "./detect.js";

export const translate = (key, params = {}) => DetectPageContext.translate(key, params);

export const getUiLanguage = () => DetectPageContext.getUiLanguage();

export const aiSessionState = {
	/** @type {Array<{ id: string, role: string, content: string, visible?: boolean, rendered?: boolean }>} */
	messages: [],
	activeSnapshotVersion: "",
	isRequestInFlight: false,
	/** @type {AbortController | null} */
	abortController: null,
	hasStarted: false,
};

/**
 * @typedef {Object} AiElements
 * @property {HTMLElement | null} configDetails
 * @property {HTMLSelectElement | null} providerSelect
 * @property {HTMLElement | null} providerDescription
 * @property {HTMLInputElement | null} baseUrlInput
 * @property {HTMLInputElement | null} apiKeyInput
 * @property {HTMLElement | null} apiKeyToggle
 * @property {HTMLInputElement | null} sessionOnlyKeyCheckbox
 * @property {HTMLInputElement | null} sanitizeSnapshotCheckbox
 * @property {HTMLButtonElement | null} clearKeysButton
 * @property {HTMLInputElement | null} modelInput
 * @property {HTMLElement | null} configHint
 * @property {HTMLButtonElement | null} startButton
 * @property {HTMLButtonElement | null} stopButton
 * @property {HTMLButtonElement | null} clearButton
 * @property {HTMLButtonElement | null} exportStructuredButton
 * @property {HTMLElement | null} messagesContainer
 * @property {HTMLElement | null} status
 * @property {HTMLTextAreaElement | null} userInput
 * @property {HTMLButtonElement | null} sendButton
 * @property {HTMLButtonElement | null} exportButton
 */

/** @type {AiElements | null} */
let cachedAiElements = null;

/**
 * 获取缓存的 AI 面板元素引用
 * @returns {AiElements}
 */
export const getAiElements = () => {
	if (!cachedAiElements) {
		cachedAiElements = {
			configDetails: document.getElementById("aiConfigDetails"),
			providerSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById("aiProviderSelect")),
			providerDescription: document.getElementById("aiProviderDescription"),
			baseUrlInput: /** @type {HTMLInputElement | null} */ (document.getElementById("aiBaseUrlInput")),
			apiKeyInput: /** @type {HTMLInputElement | null} */ (document.getElementById("aiApiKeyInput")),
			apiKeyToggle: document.getElementById("aiApiKeyToggle"),
			sessionOnlyKeyCheckbox: /** @type {HTMLInputElement | null} */ (document.getElementById("aiSessionOnlyKey")),
			sanitizeSnapshotCheckbox: /** @type {HTMLInputElement | null} */ (document.getElementById("aiSanitizeSnapshot")),
			clearKeysButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiClearKeysBtn")),
			modelInput: /** @type {HTMLInputElement | null} */ (document.getElementById("aiModelInput")),
			configHint: document.getElementById("aiConfigHint"),
			startButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiStartButton")),
			stopButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiStopButton")),
			clearButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiClearButton")),
			exportStructuredButton: /** @type {HTMLButtonElement | null} */ (
				document.getElementById("aiExportStructuredButton")
			),
			messagesContainer: document.getElementById("aiChatMessages"),
			status: document.getElementById("aiChatStatus"),
			userInput: /** @type {HTMLTextAreaElement | null} */ (document.getElementById("aiUserInput")),
			sendButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiSendButton")),
			exportButton: /** @type {HTMLButtonElement | null} */ (document.getElementById("aiExportButton")),
		};
	}
	return cachedAiElements;
};

export const getVisibleChatMessages = () => aiSessionState.messages.filter((message) => message.visible !== false);

export const getMessageById = (messageId) =>
	aiSessionState.messages.find((message) => message.id === messageId) || null;

export const setStatusToneClass = (element, tone) => {
	if (!element) {
		return;
	}

	element.classList.remove("text-muted", "text-success", "text-warning", "text-danger", "text-info");
	element.classList.add(
		tone === "success"
			? "text-success"
			: tone === "warning"
				? "text-warning"
				: tone === "danger"
					? "text-danger"
					: tone === "info"
						? "text-info"
						: "text-muted",
	);
};

/** @type {{ key: string, tone: string, params: Record<string, any> } | null} */
let lastConfigHintState = null;
/** @type {{ key: string, tone: string, params: Record<string, any> } | null} */
let lastStatusState = null;

export const setAIConfigHint = (key, tone = "muted", params = {}) => {
	const { configHint } = getAiElements();
	if (!configHint) {
		return;
	}

	lastConfigHintState = key ? { key, tone, params } : null;
	configHint.dataset.i18nKey = key || "";
	configHint.textContent = key ? translate(key, params) : "";
	setStatusToneClass(configHint, tone);
};

export const setAIStatus = (key, tone = "muted", params = {}) => {
	const { status } = getAiElements();
	if (!status) {
		return;
	}

	lastStatusState = key ? { key, tone, params } : null;
	status.dataset.i18nKey = key || "";
	status.textContent = key ? translate(key, params) : "";
	setStatusToneClass(status, tone);
};

/**
 * 原地切换界面语言时重译 AI 状态栏与配置提示文案
 */
export const refreshAIStatusLocale = () => {
	if (lastConfigHintState) {
		setAIConfigHint(lastConfigHintState.key, lastConfigHintState.tone, lastConfigHintState.params);
	}
	if (lastStatusState) {
		setAIStatus(lastStatusState.key, lastStatusState.tone, lastStatusState.params);
	}
};

export const canRenderMarkdown = () =>
	typeof (/** @type {any} */ (window).marked?.parse) === "function" &&
	typeof (/** @type {any} */ (window).DOMPurify?.sanitize) === "function";

export const escapeHtml = (value) =>
	String(value || "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");

export const copyTextToClipboard = async (text) => {
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(text);
		return;
	}

	const tempTextArea = document.createElement("textarea");
	tempTextArea.value = text;
	tempTextArea.setAttribute("readonly", "readonly");
	tempTextArea.style.position = "absolute";
	tempTextArea.style.left = "-9999px";
	document.body.appendChild(tempTextArea);
	tempTextArea.select();
	document.execCommand("copy");
	document.body.removeChild(tempTextArea);
};
