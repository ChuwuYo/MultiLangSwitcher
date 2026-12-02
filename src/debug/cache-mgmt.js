// debug/cache-mgmt.js - 缓存管理功能

import { MessageTypes } from "../shared/message-types.js";
import { requestBackground } from "../shared/shared-actions.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { debugI18n } from "../i18n/debug-i18n.js";
import { createSafeMessageElement, setSafeContent, setSafeErrorMessage, setSafeSuccessMessage } from "./safe-dom.js";

/**
 * 初始化缓存管理功能（静态文案已统一由 debug.html 的 data-i18n 声明式绑定）
 */
export const initializeCacheManagement = () => {
	const refreshCacheStatsBtn = document.getElementById("refreshCacheStatsBtn");
	if (refreshCacheStatsBtn) {
		ResourceManager.addEventListener(refreshCacheStatsBtn, "click", refreshCacheStats);
	}

	const clearDomainCacheBtn = document.getElementById("clearDomainCacheBtn");
	if (clearDomainCacheBtn) {
		ResourceManager.addEventListener(clearDomainCacheBtn, "click", clearDomainCache);
	}

	const resetCacheStatsBtn = document.getElementById("resetCacheStatsBtn");
	if (resetCacheStatsBtn) {
		ResourceManager.addEventListener(resetCacheStatsBtn, "click", resetCacheStats);
	}

	const testDomainForm = document.getElementById("testDomainForm");
	const testDomainBtn = document.getElementById("testDomainBtn");
	if (testDomainForm) {
		ResourceManager.addEventListener(testDomainForm, "submit", (event) => {
			event.preventDefault();
			testDomainCache();
		});
	} else if (testDomainBtn) {
		ResourceManager.addEventListener(testDomainBtn, "click", testDomainCache);
	}

	ResourceManager.setTimeout(() => {
		refreshCacheStats();
	}, 100);
};

/**
 * 测试域名缓存功能
 */
const testDomainCache = async () => {
	const testDomainInput = /** @type {HTMLInputElement | null} */ (document.getElementById("testDomainInput"));
	const resultElement = document.getElementById("cacheOperationResult");
	if (!testDomainInput || !resultElement) return;
	const domain = testDomainInput.value.trim();

	if (!domain) {
		setSafeErrorMessage(resultElement, debugI18n.t("please_enter_domain"));
		return;
	}

	try {
		setSafeContent(resultElement, debugI18n.t("testing_domain", { domain }));

		const response = await requestBackground(MessageTypes.TEST_DOMAIN_CACHE, {
			domain: domain,
		});
		const { language, fromCache, isUsingFallback, cacheStats } = response;

		resultElement.innerHTML = "";
		const fragment = document.createDocumentFragment();

		const successP = createSafeMessageElement(debugI18n.t("domain_test_success"), "success");
		fragment.appendChild(successP);

		if (language) {
			const resultP = document.createElement("p");
			resultP.textContent = `${debugI18n.t("domain_found")}: `;

			const domainStrong = document.createElement("strong");
			domainStrong.textContent = domain;
			resultP.appendChild(domainStrong);

			resultP.append(" → ");

			const langStrong = document.createElement("strong");
			langStrong.textContent = language;
			resultP.appendChild(langStrong);

			fragment.appendChild(resultP);

			const cacheStatusP = document.createElement("p");
			cacheStatusP.textContent = `${debugI18n.t("cache_status")}: ${fromCache ? debugI18n.t("cache_hit") : debugI18n.t("cache_miss")}`;
			fragment.appendChild(cacheStatusP);

			if (isUsingFallback) {
				const fallbackP = document.createElement("p");
				fallbackP.className = "text-muted mt-2";
				fallbackP.textContent = debugI18n.t("note_using_active_language");
				fragment.appendChild(fallbackP);
			}
		} else {
			const notFoundP = createSafeMessageElement(`${debugI18n.t("domain_not_found")}: ${domain}`, "warning");
			fragment.appendChild(notFoundP);

			const infoP = document.createElement("p");
			infoP.className = "text-muted mt-2";
			infoP.textContent = debugI18n.t("domain_not_in_rules_no_active");
			fragment.appendChild(infoP);
		}

		resultElement.appendChild(fragment);

		if (cacheStats) {
			updateCacheStatsDisplay(cacheStats);
		}
	} catch (error) {
		setSafeErrorMessage(resultElement, `${debugI18n.t("domain_test_failed")}: ${error.message}`);
		console.error("[Cache] Domain test failed:", error);
	}
};

/**
 * 通用缓存操作处理函数
 * @param {string} messageType - 消息类型
 * @param {string} successMessageKey - 成功消息的翻译键
 * @param {(() => void) | undefined} [additionalCallback] - 可选的额外回调函数
 */
const handleCacheOperation = async (messageType, successMessageKey, additionalCallback = undefined) => {
	const resultElement = document.getElementById("cacheOperationResult");

	try {
		const response = await requestBackground(messageType);

		if (response.stats) {
			updateCacheStatsDisplay(response.stats);
		}

		if (typeof additionalCallback === "function") {
			additionalCallback();
		}

		const successMessage = debugI18n.t(successMessageKey);
		setSafeSuccessMessage(resultElement, successMessage);
	} catch (error) {
		setSafeErrorMessage(resultElement, `${debugI18n.t("cache_operation_failed")}: ${error.message}`);
		console.error(`[Cache] ${debugI18n.t("cache_operation_failed")}: ${error.message}`);
	}
};

/**
 * 刷新缓存统计显示
 */
const refreshCacheStats = async () => {
	return handleCacheOperation(MessageTypes.GET_CACHE_STATS, "cache_stats_refreshed");
};

/**
 * 更新缓存统计显示
 */
const updateCacheStatsDisplay = (stats) => {
	const domainCacheSize = document.getElementById("domainCacheSize");
	const domainCacheHitRate = document.getElementById("domainCacheHitRate");
	if (domainCacheSize && domainCacheHitRate) {
		domainCacheSize.textContent = `${stats.domainCacheSize}`;
		domainCacheHitRate.textContent = `(${stats.cacheHitRate})`;
	}
};

/**
 * 清理域名缓存
 */
const clearDomainCache = async () => {
	return handleCacheOperation(MessageTypes.CLEAR_DOMAIN_CACHE, "domain_cache_cleared");
};

/**
 * 重置缓存统计
 */
const resetCacheStats = async () => {
	return handleCacheOperation(MessageTypes.RESET_CACHE_STATS, "cache_stats_reset");
};
