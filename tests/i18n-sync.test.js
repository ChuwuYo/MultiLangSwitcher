// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BaseI18n } from "../src/shared/shared-i18n-base.js";
import {
	getDefaultCustomSuffix,
	populateLanguageSelect,
	refreshCustomLanguageOptionLabels,
} from "../src/shared/shared-language-options.js";
import {
	detectCurrentLanguage,
	normalizeUiLanguage,
	persistAppLanguage,
	registerI18nInstance,
} from "../src/shared/shared-utils.js";
import { LOCAL_STORAGE_KEYS, STORAGE_KEYS } from "../src/shared/storage-keys.js";
import { LanguageToggle, ThemeManager } from "../src/shared/toggle.js";

const SAMPLE_DICTS = {
	en: {
		greeting: "Hello {name}",
		status: "Ready",
	},
	zh: {
		greeting: "你好 {name}",
		status: "就绪",
	},
};

afterEach(() => {
	localStorage.clear();
	document.body.replaceChildren();
	document.documentElement.removeAttribute("data-bs-theme");
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("Cross-context UI language synchronization (Page <-> Service Worker)", () => {
	it("normalizes UI language tags consistently", () => {
		expect(normalizeUiLanguage("en")).toBe("en");
		expect(normalizeUiLanguage("en-US")).toBe("en");
		expect(normalizeUiLanguage("zh")).toBe("zh");
		expect(normalizeUiLanguage("zh-CN")).toBe("zh");
		expect(normalizeUiLanguage("fr")).toBeNull();
		expect(normalizeUiLanguage(null)).toBeNull();
	});

	it("Service Worker BaseI18n loads user appLang from chrome.storage.local instead of Chinese browser default", async () => {
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(async () => ({ [STORAGE_KEYS.APP_LANG]: "en" })),
					set: vi.fn(async () => {}),
				},
			},
		});

		const swI18n = new BaseI18n("background", true, SAMPLE_DICTS);
		await swI18n.init();

		expect(swI18n.currentLang).toBe("en");
		expect(swI18n.t("greeting", { name: "SW" })).toBe("Hello SW");
	});

	it("Page BaseI18n automatically backfills existing localStorage app-lang into chrome.storage.local for Service Worker", async () => {
		localStorage.setItem(LOCAL_STORAGE_KEYS.APP_LANG, "en");
		const storageSet = vi.fn(async () => {});
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(async () => ({})),
					set: storageSet,
				},
			},
		});

		const pageI18n = new BaseI18n("popup", false, SAMPLE_DICTS);
		await pageI18n.init();

		expect(pageI18n.currentLang).toBe("en");
		expect(storageSet).toHaveBeenCalledWith({ [STORAGE_KEYS.APP_LANG]: "en" });
		expect(document.documentElement.lang).toBe("en");
	});

	it("keeps an in-place manual switch when init's delayed storage read resolves afterwards", async () => {
		let resolveStorage;
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(
						() =>
							new Promise((resolve) => {
								resolveStorage = resolve;
							}),
					),
					set: vi.fn(async () => {}),
				},
			},
		});
		const pageI18n = new BaseI18n("popup", false, SAMPLE_DICTS);
		const initPromise = pageI18n.init();

		expect(pageI18n.switchLanguageInPlace("en")).toBe(true);
		expect(pageI18n.currentLang).toBe("en");
		expect(pageI18n.t("status")).toBe("Ready");

		resolveStorage({ [STORAGE_KEYS.APP_LANG]: "zh" });
		await initPromise;

		expect(pageI18n.currentLang).toBe("en");
		expect(pageI18n.t("status")).toBe("Ready");
		expect(pageI18n.isReady).toBe(true);
		expect(document.documentElement.lang).toBe("en");
	});

	it("keeps an in-place Service Worker switch when init's delayed storage read resolves afterwards", async () => {
		let resolveStorage;
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(
						() =>
							new Promise((resolve) => {
								resolveStorage = resolve;
							}),
					),
					set: vi.fn(async () => {}),
				},
			},
		});
		const swI18n = new BaseI18n("background", true, SAMPLE_DICTS);
		const initPromise = swI18n.init();

		expect(swI18n.setLanguageInPlace("en", { persist: false })).toBe(true);
		expect(swI18n.currentLang).toBe("en");
		expect(swI18n.t("status")).toBe("Ready");

		resolveStorage({ [STORAGE_KEYS.APP_LANG]: "zh" });
		await initPromise;

		expect(swI18n.currentLang).toBe("en");
		expect(swI18n.t("status")).toBe("Ready");
		expect(swI18n.isReady).toBe(true);
	});

	it("supports hot-switching language in-place for both Service Worker and extension pages", async () => {
		const storageSet = vi.fn(async () => {});
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(async () => ({ [STORAGE_KEYS.APP_LANG]: "zh" })),
					set: storageSet,
				},
			},
		});

		const swI18n = new BaseI18n("background", true, SAMPLE_DICTS);
		await swI18n.init();
		expect(swI18n.currentLang).toBe("zh");
		expect(swI18n.t("status")).toBe("就绪");

		// 用户在页面切换为英文后，SW 收到 storage.onChanged 原地切换为英文
		const changed = swI18n.setLanguageInPlace("en", { persist: false });
		expect(changed).toBe(true);
		expect(swI18n.currentLang).toBe("en");
		expect(swI18n.t("status")).toBe("Ready");
	});

	it("LanguageToggle initially syncs the button from chrome.storage.local when localStorage has no language", async () => {
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "en-US" },
			storage: {
				local: {
					get: vi.fn(async () => ({ [STORAGE_KEYS.APP_LANG]: "zh" })),
					set: vi.fn(async () => {}),
				},
				onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
			},
		});
		const toggle = new LanguageToggle();
		toggle.addLanguageSelector();
		await vi.waitFor(() => expect(toggle.langBtn?.title).toBe("English"));

		expect(chrome.storage.local.get).toHaveBeenCalledWith([STORAGE_KEYS.APP_LANG]);
		expect(toggle.currentLang).toBe("zh");
		expect(toggle.langBtn?.getAttribute("aria-label")).toBe("English");
	});

	it("keeps a storage-synchronized LanguageToggle state when the initial storage read resolves afterwards", async () => {
		let resolveStorage;
		const storageRead = new Promise((resolve) => {
			resolveStorage = resolve;
		});
		vi.stubGlobal("chrome", {
			i18n: { getUILanguage: () => "zh-CN" },
			storage: {
				local: {
					get: vi.fn(() => storageRead),
					set: vi.fn(async () => {}),
				},
				onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
			},
		});
		const preventSwitch = vi.fn((event) => event.preventDefault());
		document.addEventListener("mls:language-switch-request", preventSwitch);
		const toggle = new LanguageToggle();
		toggle.addLanguageSelector();

		const storageListener = chrome.storage.onChanged.addListener.mock.calls[0][0];
		storageListener({ [STORAGE_KEYS.APP_LANG]: { newValue: "en" } }, "local");
		expect(toggle.currentLang).toBe("en");
		expect(toggle.langBtn?.title).toBe("中文");

		resolveStorage({ [STORAGE_KEYS.APP_LANG]: "zh" });
		await storageRead;
		await Promise.resolve();

		expect(toggle.currentLang).toBe("en");
		expect(toggle.langBtn?.title).toBe("中文");
		expect(preventSwitch).toHaveBeenCalledTimes(1);
		document.removeEventListener("mls:language-switch-request", preventSwitch);
	});

	it("ThemeManager applies cross-tab window storage events without writing back", () => {
		vi.stubGlobal(
			"matchMedia",
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn(),
			})),
		);
		const manager = new ThemeManager();
		manager.init();
		expect(document.documentElement.getAttribute("data-bs-theme")).toBe("light");

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: LOCAL_STORAGE_KEYS.THEME,
				newValue: "dark",
				storageArea: localStorage,
			}),
		);
		expect(document.documentElement.getAttribute("data-bs-theme")).toBe("dark");
		expect(localStorage.getItem(LOCAL_STORAGE_KEYS.THEME)).toBeNull();

		window.dispatchEvent(
			new StorageEvent("storage", {
				key: LOCAL_STORAGE_KEYS.THEME,
				newValue: null,
				storageArea: localStorage,
			}),
		);
		expect(document.documentElement.getAttribute("data-bs-theme")).toBe("light");
	});

	it("formats custom language option suffix according to extension UI language rather than navigator.language", () => {
		persistAppLanguage("en");
		const pageI18n = new BaseI18n("popup", false, SAMPLE_DICTS);
		pageI18n.setLanguageInPlace("en", { persist: false });
		registerI18nInstance("popup", pageI18n);

		expect(detectCurrentLanguage()).toBe("en");
		expect(getDefaultCustomSuffix()).toBe("Custom");

		const select = document.createElement("select");
		populateLanguageSelect(select, "fr-CH");
		expect(select.options[0].textContent).toBe("fr-CH (Custom)");

		// 原地切换到中文后刷新自定义语言后缀
		pageI18n.setLanguageInPlace("zh", { persist: true });
		refreshCustomLanguageOptionLabels(select);
		expect(select.options[0].textContent).toBe("fr-CH (自定义)");
	});
});
