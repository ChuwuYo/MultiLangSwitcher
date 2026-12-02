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
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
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
