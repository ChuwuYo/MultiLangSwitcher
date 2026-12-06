// debug-ui.js - 调试页面UI交互脚本

import { createLanguagePicker, updateLanguagePickerLabels } from "../shared/language-picker.js";
import { populateLanguageSelect } from "../shared/shared-language-options.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { registerI18nInstance } from "../shared/shared-utils.js";
import { debugI18n } from "../i18n/debug-i18n.js";
import { initAutoSwitch } from "./auto-switch.js";
import { initializeCacheManagement } from "./cache-mgmt.js";
import { initCustomLanguage } from "./custom-language.js";
import { initDiagnostics } from "./diagnostics.js";
import { initDomainRules } from "./domain-rules.js";
import { initHeaderTest } from "./header-test.js";
import { addLogMessage, initLogPanel } from "./log-panel.js";
import { initRulesFix } from "./rules-fix.js";
import { initRulesView } from "./rules-view.js";
import "../shared/toggle.js";
import { initDebugHeaders } from "./debug-headers.js";

registerI18nInstance("debug", debugI18n);

ResourceManager.addEventListener(document, "DOMContentLoaded", async () => {
	if (!debugI18n.isReady) {
		await debugI18n.ready();
	}

	const testLanguageSelect = /** @type {HTMLSelectElement | null} */ (document.getElementById("testLanguage"));
	if (testLanguageSelect) {
		populateLanguageSelect(testLanguageSelect);
		createLanguagePicker(testLanguageSelect, {
			searchPlaceholder: debugI18n.t("search_language_placeholder"),
			emptyText: debugI18n.t("no_matching_language"),
			clearLabel: debugI18n.t("clear_search"),
		});
	}

	initRulesView();
	initLogPanel();
	initDebugHeaders();
	initAutoSwitch();
	initHeaderTest();
	initRulesFix();
	initCustomLanguage();
	initDiagnostics();
	initDomainRules();
	initializeCacheManagement();

	// 接管调试页界面语言切换：原地更新文案而无需整页刷新，完整保留运行日志面板历史
	ResourceManager.addEventListener(document, "mls:language-switch-request", (event) => {
		const customEvent = /** @type {CustomEvent<{ lang?: string, fromStorage?: boolean }>} */ (event);
		const nextLang = customEvent.detail?.lang;
		if (!nextLang) return;
		event.preventDefault();

		debugI18n.switchLanguageInPlace(
			nextLang,
			() => {
				updateLanguagePickerLabels(testLanguageSelect, {
					searchPlaceholder: debugI18n.t("search_language_placeholder"),
					emptyText: debugI18n.t("no_matching_language"),
					clearLabel: debugI18n.t("clear_search"),
				});
			},
			{ persist: !customEvent.detail?.fromStorage },
		);
	});

	const cleanupResources = () => {
		ResourceManager.cleanup();

		if (typeof addLogMessage === "function") {
			addLogMessage(debugI18n.t("debug_ui_cleanup_completed"), "info");
		}
	};

	ResourceManager.addEventListener(window, "beforeunload", cleanupResources);
});
