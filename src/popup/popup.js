// --- 导入共享模块 ---
import { STORAGE_KEYS } from "../shared/storage-keys.js";
import { registerI18nInstance, sendDebugLog } from "../shared/shared-utils.js";
import { resetAcceptLanguage } from "../shared/shared-actions.js";
import { populateLanguageSelect } from "../shared/shared-language-options.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { popupI18n } from "../i18n/popup-i18n.js";
import { getEl } from "./shared.js";
import {
	debouncedUIUpdate,
	performHeaderCheckGuarded,
	refreshHeaderCheckLocale,
	showError,
	updateAutoSwitchUI,
	updateLanguageDisplay,
} from "./ui-sync.js";
import { getAutoSwitchStatus, getCurrentLanguage, setAutoSwitchStatus, updateHeaderRules } from "./language-apply.js";
import {
	closeLanguagePicker,
	createLanguagePicker,
	syncLanguagePicker,
	updateLanguagePickerLabels,
} from "../shared/language-picker.js";
import { cancelUpdateCheck, debouncedUpdateCheck, resetUpdateCheckState } from "./update-check.js";
import "../shared/toggle.js";

registerI18nInstance("popup", popupI18n);

// --- 扩展初始化 ---
ResourceManager.addEventListener(document, "DOMContentLoaded", async () => {
	if (!popupI18n.isReady) {
		await popupI18n.ready();
	}

	const languageSelect = /** @type {HTMLSelectElement} */ (getEl("languageSelect"));
	const applyButton = /** @type {HTMLButtonElement} */ (getEl("applyButton"));
	const checkHeaderBtn = getEl("checkHeaderBtn");
	const autoSwitchToggle = /** @type {HTMLInputElement} */ (getEl("autoSwitchToggle"));
	const resetBtn = getEl("resetBtn");

	populateLanguageSelect(languageSelect);
	createLanguagePicker(languageSelect, {
		searchPlaceholder: popupI18n.t("search_language_placeholder"),
		emptyText: popupI18n.t("no_matching_language"),
		placeholderText: popupI18n.t("not_set"),
		clearLabel: popupI18n.t("clear_search"),
	});
	sendDebugLog(popupI18n.t("popup_script_loaded"));

	const autoSwitchEnabled = await getAutoSwitchStatus();
	updateAutoSwitchUI(autoSwitchEnabled, autoSwitchToggle, languageSelect, applyButton);

	const currentLanguage = await getCurrentLanguage();
	updateLanguageDisplay(currentLanguage);

	const eventHandlers = {
		lastApplyTime: 0,
		autoSwitchSeq: 0,

		autoSwitchChange: async (event) => {
			const enabled = event.target.checked;
			const seq = ++eventHandlers.autoSwitchSeq;

			updateAutoSwitchUI(enabled, autoSwitchToggle, languageSelect, applyButton);

			const success = await setAutoSwitchStatus(enabled, {
				shouldShowError: () => seq === eventHandlers.autoSwitchSeq,
			});
			if (!success && seq === eventHandlers.autoSwitchSeq) {
				const authoritativeEnabled = await getAutoSwitchStatus();
				if (seq === eventHandlers.autoSwitchSeq) {
					updateAutoSwitchUI(authoritativeEnabled, autoSwitchToggle, languageSelect, applyButton);
				}
			}
		},

		applyButtonClick: async () => {
			if (!languageSelect) return;

			const selectedLanguage = languageSelect.value;

			const now = Date.now();
			if (eventHandlers.lastApplyTime && now - eventHandlers.lastApplyTime < 600) {
				sendDebugLog(popupI18n.t("apply_debounced"), "info");
				return;
			}
			eventHandlers.lastApplyTime = now;

			sendDebugLog(`${popupI18n.t("clicked_apply_button")} ${selectedLanguage}.`, "info");

			try {
				await updateHeaderRules(selectedLanguage, true);

				closeLanguagePicker();
				sendDebugLog(popupI18n.t("collapse_language_select"), "info");
			} catch (error) {
				const errorMsg = error.message || popupI18n.t("unknown_error");
				sendDebugLog(
					popupI18n.t("apply_language_failed", {
						language: selectedLanguage,
						error: errorMsg,
					}),
					"error",
				);
				showError(
					popupI18n.t("apply_language_failed_user", {
						language: selectedLanguage,
					}),
				);
			}
		},

		resetButtonClick: async () => {
			sendDebugLog(popupI18n.t("clicked_reset_button"), "info");

			try {
				await resetAcceptLanguage();

				sendDebugLog(popupI18n.t("reset_successful"), "success");
				updateLanguageDisplay(popupI18n.t("not_set"));
				if (languageSelect) {
					languageSelect.value = "";
					syncLanguagePicker(languageSelect);
				}
			} catch (error) {
				eventHandlers.handleResetError(error);
			}
		},

		handleResetError(error) {
			const errorDetails = error?.message || popupI18n.t("unknown_error");
			const userMessage = `${popupI18n.t("reset_failed_alert")}: ${errorDetails}`;
			sendDebugLog(popupI18n.t("reset_request_failed", { message: errorDetails }), "error");
			showError(userMessage);
		},

		checkHeaderBtnClick: () => {
			sendDebugLog(popupI18n.t("clicked_quick_check"), "info");
			const headerCheckResultDiv = document.getElementById("headerCheckResult");
			const headerCheckContentPre = document.getElementById("headerCheckContent");

			if (!headerCheckContentPre) return;

			if (headerCheckResultDiv) headerCheckResultDiv.classList.remove("d-none");
			headerCheckContentPre.textContent = popupI18n.t("fetching_headers");
			performHeaderCheckGuarded(headerCheckContentPre);
		},

		updateCheckBtnClick: () => {
			sendDebugLog(popupI18n.t("clicked_update_check_button"), "info");
			debouncedUpdateCheck();
		},
	};

	if (autoSwitchToggle) {
		ResourceManager.addEventListener(autoSwitchToggle, "change", eventHandlers.autoSwitchChange);
	}

	if (applyButton) {
		ResourceManager.addEventListener(applyButton, "click", eventHandlers.applyButtonClick);
	}

	if (resetBtn) {
		ResourceManager.addEventListener(resetBtn, "click", eventHandlers.resetButtonClick);
	}

	if (checkHeaderBtn) {
		ResourceManager.addEventListener(checkHeaderBtn, "click", eventHandlers.checkHeaderBtnClick);
	}

	const updateCheckBtn = getEl("updateCheckBtn");
	if (updateCheckBtn) {
		ResourceManager.addEventListener(updateCheckBtn, "click", eventHandlers.updateCheckBtnClick);
	}

	// 接管弹窗内界面语言切换：原地更新文案并平滑过渡，避免整页 reload 闪烁
	ResourceManager.addEventListener(document, "mls:language-switch-request", (event) => {
		const customEvent = /** @type {CustomEvent<{ lang?: string, fromStorage?: boolean }>} */ (event);
		const nextLang = customEvent.detail?.lang;
		if (!nextLang) return;
		event.preventDefault();

		popupI18n.switchLanguageInPlace(
			nextLang,
			() => {
				updateLanguagePickerLabels(languageSelect, {
					searchPlaceholder: popupI18n.t("search_language_placeholder"),
					emptyText: popupI18n.t("no_matching_language"),
					placeholderText: popupI18n.t("not_set"),
					clearLabel: popupI18n.t("clear_search"),
				});
				refreshHeaderCheckLocale();
				// 隐藏旧语言的瞬态通知条，避免中英混杂残留
				getEl("updateNotification")?.classList.add("d-none");
				getEl("updateErrorAlert")?.classList.add("d-none");
				getEl("errorAlert")?.classList.add("d-none");
			},
			{ persist: !customEvent.detail?.fromStorage },
		);
	});

	const onStorageChanged = (changes, areaName) => {
		if (areaName !== "session" || !changes[STORAGE_KEYS.UI_STATE]?.newValue) {
			return;
		}
		handleAutoSwitchUIUpdate(changes[STORAGE_KEYS.UI_STATE].newValue, autoSwitchToggle, languageSelect, applyButton);
	};

	let isCleanedUp = false;
	const cleanupResources = () => {
		if (isCleanedUp) return;
		isCleanedUp = true;
		chrome.storage.onChanged.removeListener(onStorageChanged);
		cancelUpdateCheck();
		resetUpdateCheckState();
		ResourceManager.cleanup();
		sendDebugLog(popupI18n.t("popup_cleanup_completed"), "info");
	};

	ResourceManager.addEventListener(window, "beforeunload", cleanupResources, {
		once: true,
	});

	ResourceManager.addEventListener(window, "pagehide", cleanupResources, {
		once: true,
	});

	ResourceManager.addEventListener(document, "visibilitychange", () => {
		if (document.hidden) {
			cancelUpdateCheck();
			sendDebugLog(popupI18n.t("popup_hidden_cancelled_update"), "info");
		}
	});

	const handleAutoSwitchUIUpdate = (uiState, autoSwitchToggle, languageSelect, applyButton) => {
		debouncedUIUpdate(() => {
			const autoSwitchEnabled = uiState.autoSwitchEnabled;

			if (typeof autoSwitchEnabled === "boolean") {
				updateAutoSwitchUI(autoSwitchEnabled, autoSwitchToggle, languageSelect, applyButton);
			}

			if (uiState.currentLanguage) {
				updateCurrentLanguageInfo(uiState.currentLanguage, languageSelect);
			}
		});
	};

	const updateCurrentLanguageInfo = (currentLanguage, languageSelect) => {
		updateLanguageDisplay(currentLanguage);

		if (languageSelect) {
			languageSelect.value = currentLanguage;
			syncLanguagePicker(languageSelect);
		}

		sendDebugLog(`${popupI18n.t("received_background_message")} ${currentLanguage}${popupI18n.t("update_ui")}`, "info");
	};

	chrome.storage.onChanged.addListener(onStorageChanged);
});
