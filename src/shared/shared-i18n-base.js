/**
 * 基础国际化类
 * 提供通用的翻译功能、跨上下文语言同步与无刷新切换，统一浏览器页面和 Service Worker 环境的加载逻辑。
 */
import { LOCAL_STORAGE_KEYS, STORAGE_KEYS } from "./storage-keys.js";
import {
	detectCurrentLanguage,
	normalizeUiLanguage,
	persistAppLanguage,
	switchLanguageAndReload,
} from "./shared-utils.js";

export class BaseI18n {
	/**
	 * 构造函数
	 * @param {string} componentName - 组件名称，用于加载对应的翻译文件。
	 * @param {boolean} [isServiceWorker=false] - 是否在 Service Worker 环境中运行。
	 * @param {Record<string, Record<string, string>>} [dictionaries] - 静态注入的双语字典对象。
	 */
	constructor(componentName, isServiceWorker = false, dictionaries = undefined) {
		if (!componentName || typeof componentName !== "string") {
			const error = new Error("Component name is required and must be a string.");
			console.error("BaseI18n constructor error:", error.message);
			throw error;
		}

		this.componentName = componentName;
		this.isServiceWorker = isServiceWorker;
		this.dictionaries = dictionaries || null;
		this.currentLang = "en";
		/** @type {Record<string, string>} */
		this.translations = {};
		this.isReady = false;
		this._switchVersion = 0;
		/** @type {Promise<void> | null} */
		this._initPromise = null;
	}

	/**
	 * 初始化翻译系统，返回一个在准备就绪时解析的 Promise。
	 * @returns {Promise<void>}
	 */
	init() {
		if (this._initPromise) {
			return this._initPromise;
		}

		this._initPromise = (async () => {
			const startVersion = this._switchVersion;
			this._detectLanguage();
			await this._syncLanguageWithStorage();
			if (this._switchVersion !== startVersion) {
				return;
			}
			try {
				await this._loadLanguageFile(this.currentLang);
			} catch (error) {
				console.error(
					`Failed to load '${this.currentLang}' translation for ${this.componentName}. Falling back to 'en'.`,
					error,
				);
				if (this.currentLang !== "en") {
					try {
						await this._loadLanguageFile("en");
						this.currentLang = "en";
					} catch (fallbackError) {
						console.error(`Failed to load fallback 'en' translation for ${this.componentName}.`, fallbackError);
						this.translations = {};
					}
				} else {
					this.translations = {};
				}
			} finally {
				this.isReady = true;
				if (!this.isServiceWorker && typeof document !== "undefined" && document.documentElement) {
					document.documentElement.lang = this.currentLang === "zh" ? "zh-CN" : "en";
				}
			}
		})();

		return this._initPromise;
	}

	/**
	 * 检测并设置当前语言（同步首屏检测）。
	 * @private
	 */
	_detectLanguage() {
		this.currentLang = detectCurrentLanguage();
	}

	/**
	 * 与 chrome.storage.local 同步界面语言：
	 * - Service Worker 无 localStorage，从 chrome.storage.local 读取用户界面语言偏好
	 * - 页面环境若已有 localStorage 设置而 chrome.storage.local 尚未同步，自动回填以使 Service Worker 立即一致
	 * @returns {Promise<void>}
	 * @private
	 */
	async _syncLanguageWithStorage() {
		if (typeof chrome === "undefined" || typeof chrome.storage?.local?.get !== "function") {
			return;
		}
		try {
			const startVersion = this._switchVersion;
			const result = /** @type {Record<string, unknown>} */ (await chrome.storage.local.get([STORAGE_KEYS.APP_LANG]));
			if (this._switchVersion !== startVersion) {
				return;
			}
			const storedLang = normalizeUiLanguage(result?.[STORAGE_KEYS.APP_LANG]);
			const localLang =
				!this.isServiceWorker && typeof localStorage !== "undefined"
					? normalizeUiLanguage(localStorage.getItem(LOCAL_STORAGE_KEYS.APP_LANG))
					: null;

			if (this.isServiceWorker) {
				if (storedLang) {
					this.currentLang = storedLang;
				}
				return;
			}

			if (localLang) {
				this.currentLang = localLang;
				if (storedLang !== localLang && typeof chrome.storage?.local?.set === "function") {
					await chrome.storage.local.set({ [STORAGE_KEYS.APP_LANG]: localLang });
				}
			} else if (storedLang) {
				this.currentLang = storedLang;
				if (typeof localStorage !== "undefined") {
					localStorage.setItem(LOCAL_STORAGE_KEYS.APP_LANG, storedLang);
				}
			}
		} catch (_error) {
			// 存储不可用时保持 _detectLanguage 的同步检测结果
		}
	}

	/**
	 * 统一的语言文件加载器。
	 * @param {string} lang - 要加载的语言代码 ('en', 'zh')。
	 * @returns {Promise<void>}
	 * @private
	 */
	async _loadLanguageFile(lang) {
		const dictionary = this.dictionaries?.[lang];
		if (dictionary) {
			this.translations = dictionary;
			return;
		}
		throw new Error(`Translation '${this.componentName}-${lang}' not found in injected dictionaries.`);
	}

	/**
	 * 获取翻译文本。
	 * @param {string} key - 翻译键。
	 * @param {Record<string, unknown>} [params={}] - 用于替换占位符的参数。
	 * @returns {string} 翻译后的文本。
	 */
	t(key, params = {}) {
		if (!this.isReady || !this.translations) {
			return this._formatString(key, params);
		}

		const text = this.translations[key] || key;
		return this._formatString(text, params);
	}

	/**
	 * 通用声明式翻译扫描器：处理带 data-i18n* 属性的元素。
	 * - data-i18n="key"             → textContent
	 * - data-i18n-title="key"       → title 属性
	 * - data-i18n-placeholder="key" → placeholder 属性
	 * - data-i18n-alt="key"         → alt 属性
	 * - data-i18n-aria-label="key"  → aria-label 属性
	 * 子类的 _applyTranslations 应先调用本方法，再处理特殊 DOM 结构。
	 * 约束：不允许 data-i18n 嵌套（父元素 textContent 覆盖会分离子节点）。
	 * @param {ParentNode} [root=document] - 扫描根节点
	 * @protected
	 */
	_applyDataAttributes(root = document) {
		for (const el of root.querySelectorAll("[data-i18n]")) {
			const key = /** @type {HTMLElement} */ (el).dataset.i18n;
			if (key) el.textContent = this.t(key);
		}
		for (const el of root.querySelectorAll("[data-i18n-title]")) {
			const key = /** @type {HTMLElement} */ (el).dataset.i18nTitle;
			if (key) /** @type {HTMLElement} */ (el).title = this.t(key);
		}
		for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
			const key = /** @type {HTMLElement} */ (el).dataset.i18nPlaceholder;
			if (key) /** @type {HTMLInputElement} */ (el).placeholder = this.t(key);
		}
		for (const el of root.querySelectorAll("[data-i18n-alt]")) {
			const key = /** @type {HTMLElement} */ (el).dataset.i18nAlt;
			if (key) /** @type {HTMLImageElement} */ (el).alt = this.t(key);
		}
		for (const el of root.querySelectorAll("[data-i18n-aria-label]")) {
			const key = /** @type {HTMLElement} */ (el).dataset.i18nAriaLabel;
			if (key) el.setAttribute("aria-label", this.t(key));
		}
	}

	/**
	 * 子类可覆写的 DOM 翻译钩子。
	 * @protected
	 */
	_applyTranslations() {
		this._applyDataAttributes();
	}

	/**
	 * 格式化字符串，替换占位符。
	 * @param {string} str - 包含占位符的字符串。
	 * @param {Record<string, unknown>} [params] - 参数对象。
	 * @returns {string} 格式化后的字符串。
	 * @private
	 */
	_formatString(str, params) {
		if (!params || typeof params !== "object") {
			return str;
		}

		let result = str;
		for (const [param, value] of Object.entries(params)) {
			result = result.split(`{${param}}`).join(String(value));
		}
		return result;
	}

	/**
	 * 允许外部代码等待翻译系统准备就绪。
	 * @returns {Promise<void>}
	 */
	ready() {
		return this._initPromise || this.init();
	}

	/**
	 * 原地切换语言字典并可选持久化（支持页面与 Service Worker 实时热切换）
	 * @param {string} lang - 目标语言代码 ('en' | 'zh')
	 * @param {{ persist?: boolean }} [options={}] - persist=false 时仅同步内存与本地缓存，避免 storage.onChanged 循环回写
	 * @returns {boolean} 是否发生语言切换
	 */
	setLanguageInPlace(lang, { persist = true } = {}) {
		const normalized = normalizeUiLanguage(lang);
		if (!normalized) {
			return false;
		}
		const dictionary = this.dictionaries?.[normalized];
		if (!dictionary) {
			return false;
		}
		const changed = !this.isReady || normalized !== this.currentLang || this.translations !== dictionary;
		this._switchVersion++;
		this.currentLang = normalized;
		this.translations = dictionary;
		this.isReady = true;

		if (!this.isServiceWorker) {
			if (persist) {
				persistAppLanguage(normalized);
			} else if (typeof localStorage !== "undefined") {
				try {
					localStorage.setItem(LOCAL_STORAGE_KEYS.APP_LANG, normalized);
				} catch (_error) {}
			}
			if (typeof document !== "undefined" && document.documentElement) {
				document.documentElement.lang = normalized === "zh" ? "zh-CN" : "en";
			}
		}

		return changed;
	}

	/**
	 * 无刷新原地切换页面界面语言（支持 View Transition 交叉淡化，自动尊重减弱动态偏好）
	 * @param {string} lang - 目标语言代码 ('en' | 'zh')
	 * @param {() => void} [onDomUpdate] - 同帧内同步动态组件文案的回调
	 * @param {{ persist?: boolean }} [options={}] - 持久化选项
	 * @returns {boolean}
	 */
	switchLanguageInPlace(lang, onDomUpdate = undefined, options = {}) {
		if (this.isServiceWorker || !this.setLanguageInPlace(lang, options)) {
			return false;
		}

		const applyAll = () => {
			this._applyTranslations();
			if (typeof onDomUpdate === "function") {
				onDomUpdate();
			}
		};

		const prefersReducedMotion =
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const docWithTransition = /** @type {Document & { startViewTransition?: (cb: () => void) => unknown }} */ (
			document
		);

		if (!prefersReducedMotion && typeof docWithTransition.startViewTransition === "function") {
			docWithTransition.startViewTransition(applyAll);
		} else {
			applyAll();
		}

		return true;
	}

	/**
	 * 切换语言并重新加载页面（仅限浏览器环境回退使用）。
	 * @param {string} lang - 目标语言代码。
	 */
	switchLanguage(lang) {
		if (this.isServiceWorker) {
			return;
		}
		if (lang === this.currentLang) {
			return;
		}
		switchLanguageAndReload(lang);
	}
}
