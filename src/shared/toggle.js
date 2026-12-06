// toggle.js - 通用切换按钮功能（语言切换 + 主题切换 + 跨标签页同步）
import { LOCAL_STORAGE_KEYS, STORAGE_KEYS } from "./storage-keys.js";
import { detectCurrentLanguage, normalizeUiLanguage, switchLanguageAndReload } from "./shared-utils.js";
import { ResourceManager } from "./shared-resource-manager.js";

// 语言切换功能（复用共享工具函数，并与 chrome.storage.local 跨页同步）
export class LanguageToggle {
	constructor() {
		this.currentLang = detectCurrentLanguage();
		/** @type {HTMLButtonElement | null} */
		this.langBtn = null;
		this._langVersion = 0;
		/** @type {((changes: Record<string, chrome.storage.StorageChange>, areaName: string) => void) | null} */
		this._storageListener = null;
	}

	/**
	 * 同步按钮标题与无障碍标签
	 * @param {string} lang - 当前界面语言 ('en' | 'zh')
	 */
	syncButtonState(lang) {
		const normalized = normalizeUiLanguage(lang) || detectCurrentLanguage();
		this.currentLang = normalized;
		this._langVersion++;
		if (!this.langBtn) return;
		const nextTargetLabel = normalized === "zh" ? "English" : "中文";
		this.langBtn.title = nextTargetLabel;
		this.langBtn.setAttribute("aria-label", nextTargetLabel);
	}

	/**
	 * 切换语言设置（回退至整页刷新）
	 * @param {string} lang - 目标语言代码
	 */
	switchLanguage(lang) {
		const switched = switchLanguageAndReload(lang);
		if (switched) {
			this.syncButtonState(lang);
		}
	}

	/**
	 * 请求切换界面语言（优先派发可取消的原地切换事件，未接管时回退到刷新）
	 * @param {string} nextLang - 目标语言 ('en' | 'zh')
	 * @param {{ fromStorage?: boolean }} [options={}]
	 */
	requestLanguageSwitch(nextLang, { fromStorage = false } = {}) {
		const normalized = normalizeUiLanguage(nextLang);
		if (!normalized || normalized === this.currentLang) return;
		this._langVersion++;

		const requestEvent = new CustomEvent("mls:language-switch-request", {
			cancelable: true,
			detail: { lang: normalized, fromStorage },
		});
		// 若当前页面监听并接管了原地无刷新切换，则跳过整页 reload
		if (!document.dispatchEvent(requestEvent)) {
			this.syncButtonState(normalized);
			return;
		}
		if (!fromStorage) {
			this.switchLanguage(normalized);
		}
	}

	/**
	 * 添加语言选择器按钮到页面并订阅跨页语言变更
	 */
	addLanguageSelector() {
		const langBtn = document.createElement("button");
		langBtn.type = "button";
		langBtn.id = "langToggleBtn";
		langBtn.className = "toggle";
		langBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>`;

		this.langBtn = langBtn;
		this.syncButtonState(this.currentLang);

		// 根据页面类型设置位置
		const isPopup = document.body.classList.contains("popup-body");
		langBtn.style[isPopup ? "left" : "right"] = isPopup ? "10px" : "60px";

		document.body.appendChild(langBtn);

		ResourceManager.addEventListener(langBtn, "click", () => {
			const nextLang = this.currentLang === "zh" ? "en" : "zh";
			this.requestLanguageSwitch(nextLang, { fromStorage: false });
		});

		if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
			const listener = (changes, areaName) => {
				if (areaName !== "local" || !changes[STORAGE_KEYS.APP_LANG]?.newValue) {
					return;
				}
				const nextLang = normalizeUiLanguage(changes[STORAGE_KEYS.APP_LANG].newValue);
				if (nextLang) {
					this._langVersion++;
					if (nextLang !== this.currentLang) {
						this.requestLanguageSwitch(nextLang, { fromStorage: true });
					}
				}
			};
			this._storageListener = listener;
			chrome.storage.onChanged.addListener(listener);
		}

		if (!localStorage.getItem(LOCAL_STORAGE_KEYS.APP_LANG) && typeof chrome?.storage?.local?.get === "function") {
			const initVersion = this._langVersion;
			chrome.storage.local
				.get([STORAGE_KEYS.APP_LANG])
				.then((result) => {
					const storedLang = normalizeUiLanguage(result?.[STORAGE_KEYS.APP_LANG]);
					if (storedLang && this._langVersion === initVersion) {
						this.syncButtonState(storedLang);
					}
				})
				.catch(() => {});
		}
	}
}

/**
 * 主题管理功能类
 */
export class ThemeManager {
	constructor() {
		this.themeToggleBtn = document.getElementById("themeToggleBtn");
		this.prefersDarkScheme = window.matchMedia("(prefers-color-scheme: dark)");

		this.themeButtonDetails = {
			dark: {
				icon: '<img src="../../assets/images/sun.svg" alt="Light Mode" width="16" height="16" class="invert-on-dark">',
				state: "on",
			},
			light: {
				icon: '<img src="../../assets/images/moon.svg" alt="Dark Mode" width="16" height="16" class="invert-on-dark">',
				state: "off",
			},
		};
	}

	/**
	 * 初始化主题管理器
	 */
	init() {
		// 应用初始主题（未保存用户偏好时不写 localStorage，以保留跟随系统主题能力）
		const savedTheme = localStorage.getItem(LOCAL_STORAGE_KEYS.THEME);
		if (savedTheme) {
			this.applyTheme(savedTheme, { persist: false });
		} else {
			this.applyTheme(this.prefersDarkScheme.matches ? "dark" : "light", { persist: false });
		}

		this.setupEventListeners();
	}

	/**
	 * 应用指定主题
	 * @param {string} theme - 主题名称
	 * @param {{ persist?: boolean }} [options]
	 */
	applyTheme(theme, { persist = false } = {}) {
		document.documentElement.setAttribute("data-bs-theme", theme);
		if (persist) {
			localStorage.setItem(LOCAL_STORAGE_KEYS.THEME, theme);
		}

		if (!this.themeToggleBtn) return;

		const details = this.themeButtonDetails[theme];
		if (details) {
			this.themeToggleBtn.innerHTML = details.icon;
			this.themeToggleBtn.setAttribute("data-state", details.state);
		}
	}

	/**
	 * 设置事件监听器
	 */
	setupEventListeners() {
		if (this.themeToggleBtn) {
			ResourceManager.addEventListener(this.themeToggleBtn, "click", () => {
				const currentTheme = document.documentElement.getAttribute("data-bs-theme");
				const newTheme = currentTheme === "dark" ? "light" : "dark";
				this.applyTheme(newTheme, { persist: true });
			});
		}

		// 同一源的其他扩展标签页修改主题时同步显示（不回写，避免循环）
		ResourceManager.addEventListener(window, "storage", (event) => {
			if (event.key === LOCAL_STORAGE_KEYS.THEME) {
				this.applyTheme(event.newValue || (this.prefersDarkScheme.matches ? "dark" : "light"), {
					persist: false,
				});
			}
		});

		// 监听操作系统主题变化
		ResourceManager.addEventListener(this.prefersDarkScheme, "change", (e) => {
			if (!localStorage.getItem(LOCAL_STORAGE_KEYS.THEME)) {
				this.applyTheme(e.matches ? "dark" : "light", { persist: false });
			}
		});
	}
}

/**
 * 初始化页面功能
 */
/** @type {LanguageToggle | null} */
let languageToggle = null;

const initializePage = async () => {
	try {
		const themeManager = new ThemeManager();
		themeManager.init();

		languageToggle = new LanguageToggle();
		languageToggle.addLanguageSelector();
	} catch (error) {
		console.error("Error initializing page:", error);
	}
};

ResourceManager.addEventListener(document, "DOMContentLoaded", initializePage);

const cleanupResources = () => {
	if (languageToggle?._storageListener && typeof chrome?.storage?.onChanged?.removeListener === "function") {
		chrome.storage.onChanged.removeListener(languageToggle._storageListener);
		languageToggle._storageListener = null;
	}
	ResourceManager.cleanup();
};

ResourceManager.addEventListener(window, "beforeunload", cleanupResources);
