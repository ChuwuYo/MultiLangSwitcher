/**
 * 共享工具函数模块
 * 提供调试日志、语言检测、跨上下文语言持久化、本地化翻译等通用功能
 */
import { MessageTypes } from "./message-types.js";
import { LOCAL_STORAGE_KEYS, STORAGE_KEYS } from "./storage-keys.js";

/** @type {Map<string, import("./shared-i18n-base.js").BaseI18n>} */
const i18nRegistry = new Map();

/**
 * 归一化界面语言代码（仅支持 'en' | 'zh'）
 * @param {unknown} lang - 原始语言标识
 * @returns {"en" | "zh" | null}
 */
const normalizeUiLanguage = (lang) => {
	if (typeof lang !== "string") return null;
	const lower = lang.trim().toLowerCase();
	if (lower.startsWith("zh")) return "zh";
	if (lower.startsWith("en")) return "en";
	return null;
};

/**
 * 检测浏览器或扩展环境的默认界面语言
 * @returns {"en" | "zh"}
 */
const detectBrowserUiLanguage = () => {
	const langSource =
		(typeof chrome !== "undefined" &&
			typeof chrome.i18n?.getUILanguage === "function" &&
			chrome.i18n.getUILanguage()) ||
		(typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language) ||
		"en";
	return normalizeUiLanguage(langSource) || "en";
};

/**
 * 检测当前界面语言设置（单一真相源：优先 localStorage 首屏缓存 -> 已就绪 i18n 实例 -> 浏览器 UI 语言）
 * @returns {"en" | "zh"} 语言代码 ('zh' 或 'en')
 */
const detectCurrentLanguage = () => {
	if (typeof localStorage !== "undefined") {
		try {
			const saved = normalizeUiLanguage(localStorage.getItem(LOCAL_STORAGE_KEYS.APP_LANG));
			if (saved) return saved;
		} catch (_error) {}
	}
	for (const instance of i18nRegistry.values()) {
		if (instance?.isReady) {
			const registeredLang = normalizeUiLanguage(instance.currentLang);
			if (registeredLang) return registeredLang;
		}
	}
	return detectBrowserUiLanguage();
};

/**
 * 持久化界面语言设置（同时写入 localStorage 首屏同步缓存与 chrome.storage.local 跨上下文权威存储）
 * @param {string} lang - 目标语言代码 ('en' | 'zh')
 * @returns {"en" | "zh" | null} 归一化后的语言代码；无效输入返回 null
 */
const persistAppLanguage = (lang) => {
	const normalized = normalizeUiLanguage(lang);
	if (!normalized) return null;

	if (typeof localStorage !== "undefined") {
		try {
			localStorage.setItem(LOCAL_STORAGE_KEYS.APP_LANG, normalized);
		} catch (_error) {}
	}

	if (typeof chrome !== "undefined" && typeof chrome.storage?.local?.set === "function") {
		try {
			Promise.resolve(chrome.storage.local.set({ [STORAGE_KEYS.APP_LANG]: normalized })).catch(() => {});
		} catch (_error) {}
	}

	return normalized;
};

/**
 * 切换语言设置（浏览器页面环境回退使用）
 * 保存语言设置到 localStorage + chrome.storage.local 并刷新页面
 * @param {string} lang - 目标语言代码
 * @returns {boolean} 是否成功切换
 */
const switchLanguageAndReload = (lang) => {
	try {
		if (typeof localStorage === "undefined" || typeof location === "undefined") {
			console.warn("Language switch not supported in this environment");
			return false;
		}

		const normalized = normalizeUiLanguage(lang);
		if (!normalized) return false;

		const currentLang = detectCurrentLanguage();
		if (normalized === currentLang) return false;

		persistAppLanguage(normalized);
		location.reload();
		return true;
	} catch (error) {
		console.error("Error switching language:", error);
		return false;
	}
};

/**
 * 发送调试日志消息到调试面板
 * @param {string} message - 日志消息内容
 * @param {string} [logType="info"] - 日志类型 (info, warning, error, success)
 * @param {{ source?: string }} [options={}] - 附加元信息（如 source: "background"）
 */
const sendDebugLog = (message, logType = "info", options = {}) => {
	if (!message) return;

	try {
		if (chrome?.runtime?.sendMessage) {
			chrome.runtime
				.sendMessage({
					type: MessageTypes.DEBUG_LOG,
					message: String(message),
					logType,
					...(options?.source ? { source: options.source } : {}),
				})
				.catch(() => {
					// 静默处理消息发送失败，避免控制台噪音
				});
		}
	} catch (error) {
		console.warn("Debug log failed:", error);
	}
};

/**
 * 注册 i18n 实例（各页面/后台在创建实例后调用），取代全局变量嗅探
 * @param {string} context - 上下文名称（"popup" / "debug" / "detect" / "background"）
 * @param {import("./shared-i18n-base.js").BaseI18n} instance - i18n 实例
 */
const registerI18nInstance = (context, instance) => {
	i18nRegistry.set(context, instance);
};

/**
 * 获取更新相关的本地化翻译
 * @param {string} key - 翻译键
 * @param {Record<string, unknown>} [params={}] - 参数对象，用于替换翻译文本中的占位符
 * @param {string} [context="popup"] - 上下文 ('popup' 或 'background')
 * @returns {string} 本地化的文本
 */
const getUpdateTranslation = (key, params = {}, context = "popup") => {
	try {
		const preferred = i18nRegistry.get(context);
		const availableI18nInstances = [
			...(preferred ? [preferred] : []),
			...[...i18nRegistry.values()].filter((instance) => instance !== preferred),
		].filter((instance) => instance?.isReady);

		for (const i18nInstance of availableI18nInstances) {
			try {
				const translation = i18nInstance.t(key, params);
				if (translation && translation !== key) {
					return translation;
				}
			} catch (_error) {}
		}

		return getFallbackTranslation(key, params);
	} catch (error) {
		console.warn("Failed to get update translation:", error);
		return getFallbackTranslation(key, params);
	}
};

/**
 * 获取简化的通用 fallback 翻译
 * 优先取已注册且已就绪的 i18n 实例语言，无就绪实例时确定性回退至 "en"（避免受宿主系统 navigator.language 干扰）
 * @param {string} key - 翻译键
 * @param {Record<string, unknown>} [params={}] - 参数对象
 * @returns {string} fallback 翻译文本
 */
const getFallbackTranslation = (key, params = {}) => {
	const mainI18n = i18nRegistry.values().next().value ?? null;
	const currentLang = (mainI18n?.isReady && normalizeUiLanguage(mainI18n.currentLang)) || "en";

	const fallbackTranslations = {
		en: {
			no_release_notes: "No release notes provided.",
			update_check_failed: "Update check failed: {error}",
			version_comparison_failed: "Version comparison failed: {error}",
			failed_load_persistent_cache: "Failed to load persistent cache: {error}",
			failed_cache_update_info: "Failed to cache update info persistently: {error}",
			failed_clear_persistent_cache: "Failed to clear persistent cache: {error}",
			github_api_failed_trying_fallback: "GitHub API failed ({error}), trying jsDelivr fallback...",
			jsdelivr_fallback_failed: "jsDelivr fallback also failed: {error}",
			debug_log_started: "Debug log started",
		},
		zh: {
			no_release_notes: "未提供版本说明。",
			update_check_failed: "检查更新失败: {error}",
			version_comparison_failed: "版本比较失败: {error}",
			failed_load_persistent_cache: "加载持久化缓存失败: {error}",
			failed_cache_update_info: "持久化缓存更新信息失败: {error}",
			failed_clear_persistent_cache: "清除持久化缓存失败: {error}",
			github_api_failed_trying_fallback: "GitHub API 失败（{error}），正在尝试 jsDelivr 备用源...",
			jsdelivr_fallback_failed: "jsDelivr 备用源也失败了：{error}",
			debug_log_started: "调试日志已启动",
		},
	};

	const translations = fallbackTranslations[currentLang] || fallbackTranslations.en;
	let text = translations[key] || key;

	if (params && typeof params === "object") {
		for (const [param, value] of Object.entries(params)) {
			text = text.split(`{${param}}`).join(String(value));
		}
	}

	return text;
};

/**
 * 发送本地化的更新相关调试日志
 * @param {string} key - 翻译键
 * @param {Record<string, unknown>} [params={}] - 参数对象
 * @param {string} [logType="info"] - 日志类型 (info, warning, error, success)
 */
const sendLocalizedUpdateLog = (key, params = {}, logType = "info") => {
	try {
		const message = getUpdateTranslation(key, params, "popup");
		sendDebugLog(message, logType);
	} catch (error) {
		console.error("Error in sendLocalizedUpdateLog:", error);
		const fallbackMessage = getFallbackTranslation(key, params);
		sendDebugLog(fallbackMessage, logType);
	}
};

export {
	normalizeUiLanguage,
	detectBrowserUiLanguage,
	detectCurrentLanguage,
	persistAppLanguage,
	switchLanguageAndReload,
	sendDebugLog,
	registerI18nInstance,
	getUpdateTranslation,
	getFallbackTranslation,
	sendLocalizedUpdateLog,
};
