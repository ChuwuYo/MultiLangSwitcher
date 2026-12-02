// popup/ui-sync.js - 弹窗页面 DOM 同步与显示辅助

import { fetchHeadersFromEndpoints, createLocalizedExternalCheckLinks } from "../shared/header-check-utils.js";
import { normalizeLanguageOptionValue } from "../shared/shared-language-options.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { sendDebugLog } from "../shared/shared-utils.js";
import { popupI18n } from "../i18n/popup-i18n.js";
import { syncLanguagePicker } from "../shared/language-picker.js";
import { getEl, runDOMUpdate } from "./shared.js";

/**
 * 更新自动切换UI状态
 * 后置条件：会将 autoSwitchToggle.checked 同步为 enabled，调用方无需预先设置
 * @param {boolean} enabled - 是否启用自动切换
 * @param {HTMLInputElement} autoSwitchToggle - 自动切换开关元素
 * @param {HTMLSelectElement} languageSelect - 语言选择元素
 * @param {HTMLButtonElement} applyButton - 应用按钮元素
 */
export const updateAutoSwitchUI = (enabled, autoSwitchToggle, languageSelect, applyButton) => {
	if (!autoSwitchToggle) return;

	autoSwitchToggle.checked = !!enabled;

	if (languageSelect) {
		languageSelect.disabled = !!enabled;
		syncLanguagePicker(languageSelect);
	}
	if (applyButton) applyButton.disabled = !!enabled;

	const statusMsg = enabled ? popupI18n.t("enabled") : popupI18n.t("disabled");
	const actionMsg = enabled ? popupI18n.t("disable_manual_selection") : popupI18n.t("enable_manual_selection");

	sendDebugLog(`${popupI18n.t("auto_switch_function")}${statusMsg}, ${actionMsg}.`, "info");
};

/** @type {number | null} */
let showErrorTimerId = null;

/**
 * 显示错误消息
 * @param {string} message - 错误消息
 */
export const showError = (message) => {
	if (!message) return;

	const errorAlert = getEl("errorAlert");
	const errorMessage = getEl("errorMessage");

	if (!errorAlert || !errorMessage) return;

	errorMessage.textContent = message;
	errorAlert.classList.remove("d-none");

	if (showErrorTimerId) {
		ResourceManager.clearTimeout(showErrorTimerId);
	}
	showErrorTimerId = ResourceManager.setTimeout(() => {
		showErrorTimerId = null;
		errorAlert.classList.add("d-none");
	}, 5000);
};

/**
 * 显示头部检查错误信息
 * @param {HTMLElement} element - 用于显示结果的元素
 * @param {string} messageKey - 国际化消息键
 */
const displayHeaderCheckError = (element, messageKey) => {
	const fragment = document.createDocumentFragment();
	fragment.appendChild(document.createTextNode(popupI18n.t(messageKey)));
	fragment.appendChild(document.createElement("br"));
	fragment.appendChild(createLocalizedExternalCheckLinks((key) => popupI18n.t(key)));
	element.replaceChildren(fragment);
};

/**
 * 记录最近一次快速检查结果状态，支持无刷新切换界面语言时保留并重译结果面板
 * @type {{ status: "loading" | "success" | "empty" | "error", acceptLanguage?: string, errorKey?: string } | null}
 */
let lastHeaderCheckState = null;

const renderHeaderCheckState = (headerCheckContentPre, state) => {
	if (!headerCheckContentPre || !state) return;
	if (state.status === "loading") {
		headerCheckContentPre.textContent = `${popupI18n.t("fetching_headers")}...`;
	} else if (state.status === "success" && state.acceptLanguage) {
		headerCheckContentPre.innerHTML = "";
		const fragment = document.createDocumentFragment();
		fragment.appendChild(document.createTextNode("Accept-Language: "));
		const span = document.createElement("span");
		span.className = "text-success fw-bold";
		span.textContent = state.acceptLanguage;
		fragment.appendChild(span);
		headerCheckContentPre.appendChild(fragment);
	} else if (state.status === "empty") {
		headerCheckContentPre.textContent = popupI18n.t("no_accept_language_header");
	} else if (state.status === "error" && state.errorKey) {
		displayHeaderCheckError(headerCheckContentPre, state.errorKey);
	}
};

/**
 * 当弹窗原地切换界面语言时，重译已展开的快速检查结果面板，防止被 data-i18n 默认文案覆盖
 */
export const refreshHeaderCheckLocale = () => {
	const headerCheckContentPre = getEl("headerCheckContent");
	if (headerCheckContentPre && lastHeaderCheckState) {
		renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
	}
};

/**
 * 更新语言显示
 * @param {string} language - 语言代码
 * @param {boolean} showSuccess - 是否显示成功提示
 */
export const updateLanguageDisplay = (language, showSuccess = false) => {
	if (!language) return;
	const normalizedLanguage = normalizeLanguageOptionValue(language);

	const currentLanguageSpan = getEl("currentLanguage");
	const languageSelect = /** @type {HTMLSelectElement | null} */ (getEl("languageSelect"));

	if (currentLanguageSpan && currentLanguageSpan.textContent === normalizedLanguage && !showSuccess) {
		if (languageSelect && languageSelect.value !== normalizedLanguage) {
			languageSelect.value = normalizedLanguage;
			syncLanguagePicker(languageSelect);
		}
		return;
	}

	if (currentLanguageSpan) currentLanguageSpan.textContent = normalizedLanguage;
	if (languageSelect) {
		languageSelect.value = normalizedLanguage;
		syncLanguagePicker(languageSelect);
	}

	if (showSuccess) {
		const statusTextElement = getEl("statusText");
		if (!statusTextElement) return;

		const oldSuccessSpan = statusTextElement.querySelector(".text-success");
		if (oldSuccessSpan) oldSuccessSpan.remove();

		const successSpan = document.createElement("span");
		successSpan.className = "text-success ms-1";
		successSpan.textContent = popupI18n.t("applied");

		if (currentLanguageSpan) {
			currentLanguageSpan.insertAdjacentElement("afterend", successSpan);
		} else {
			statusTextElement.appendChild(successSpan);
		}

		ResourceManager.setTimeout(() => {
			if (successSpan.parentNode) {
				successSpan.remove();
			}
		}, 2000);
	}
};

/**
 * 快速检查防重入控制器：请求未返回期间禁止重复触发
 * @param {HTMLElement} headerCheckContentPre - 用于显示结果的 <pre> 元素
 */
let headerCheckInFlight = false;
export const performHeaderCheckGuarded = async (headerCheckContentPre) => {
	if (headerCheckInFlight) {
		return;
	}
	headerCheckInFlight = true;
	const checkHeaderBtn = /** @type {HTMLButtonElement|null} */ (getEl("checkHeaderBtn"));
	if (checkHeaderBtn) {
		checkHeaderBtn.disabled = true;
	}
	try {
		await performHeaderCheck(headerCheckContentPre);
	} finally {
		headerCheckInFlight = false;
		if (checkHeaderBtn) {
			checkHeaderBtn.disabled = false;
		}
	}
};

/**
 * 执行头部快速检查（纯逻辑，不含重入控制）
 * @param {HTMLElement} headerCheckContentPre - 用于显示结果的 <pre> 元素
 */
export const performHeaderCheck = async (headerCheckContentPre) => {
	try {
		lastHeaderCheckState = { status: "loading" };
		renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
		sendDebugLog(popupI18n.t("start_quick_check"), "info");

		const result = await fetchHeadersFromEndpoints();

		if (result.success) {
			sendDebugLog(`${popupI18n.t("successfully_got_headers_from")} ${result.endpoint}`, "success");

			if (result.acceptLanguage) {
				sendDebugLog(`${popupI18n.t("quick_check_detected_accept_language")} ${result.acceptLanguage}.`, "success");
				lastHeaderCheckState = { status: "success", acceptLanguage: result.acceptLanguage };
				renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
			} else {
				sendDebugLog(popupI18n.t("quick_check_no_accept_language"), "warning");
				lastHeaderCheckState = { status: "empty" };
				renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
			}
		} else {
			sendDebugLog(`${popupI18n.t("quick_check_failed_all_points")}: ${result.error}`, "error");
			lastHeaderCheckState = { status: "error", errorKey: "all_detection_points_failed_info" };
			renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
		}
	} catch (error) {
		sendDebugLog(popupI18n.t("quick_check_unexpected_error", { message: error.message }), "error");
		lastHeaderCheckState = { status: "error", errorKey: "detection_error" };
		renderHeaderCheckState(headerCheckContentPre, lastHeaderCheckState);
	}
};

let lastUIUpdate = 0;
/** @type {number | null} */
let uiUpdateTimer = null;
/**
 * 轻量级 UI 更新节流防抖
 */
export const debouncedUIUpdate = (updateFn, delay = 16) => {
	if (typeof updateFn !== "function") return;

	if (uiUpdateTimer) {
		ResourceManager.clearTimeout(uiUpdateTimer);
		uiUpdateTimer = null;
	}

	const now = Date.now();

	if (now - lastUIUpdate > delay) {
		lastUIUpdate = now;
		runDOMUpdate(updateFn);
		return;
	}

	uiUpdateTimer = ResourceManager.setTimeout(() => {
		lastUIUpdate = Date.now();
		runDOMUpdate(updateFn);
		uiUpdateTimer = null;
	}, delay);
};
