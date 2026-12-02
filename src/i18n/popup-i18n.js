import { BaseI18n } from "../shared/shared-i18n-base.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { popupEn, popupZh } from "./popup-dict.js";

/**
 * 弹窗页面国际化类
 * 继承基础国际化类，专门用于 popup 页面
 */
class PopupI18n extends BaseI18n {
	constructor() {
		super("popup", false, { en: popupEn, zh: popupZh });
	}

	/**
	 * 初始化并应用翻译到 DOM。
	 */
	async applyTranslationsToDOM() {
		await this.init();
		this._applyTranslations();
	}

	/**
	 * 将翻译应用到 DOM 元素。
	 * @protected
	 */
	_applyTranslations() {
		this._applyDataAttributes();

		// 设置页面标题
		document.title = this.t("extension_name");

		// 状态行：保留已加载的生效语言代码，若为未设置状态则切换为目标语言的 "未设置" / "Not Set"
		const currentLangSpan = document.querySelector("#currentLanguage");
		const currentLangText = currentLangSpan ? currentLangSpan.textContent : "";
		const notSetCandidates = new Set([
			this.dictionaries?.en?.not_set || "Not Set",
			this.dictionaries?.zh?.not_set || "未设置",
		]);
		const shouldKeepCurrent = Boolean(currentLangText && !notSetCandidates.has(currentLangText));

		const statusText = document.querySelector("#statusText");
		if (statusText) {
			statusText.textContent = this.t("current_language");
			const span = document.createElement("span");
			span.id = "currentLanguage";
			span.textContent = shouldKeepCurrent ? currentLangText : this.t("not_set");
			statusText.appendChild(span);
		}
	}
}

// 创建全局实例
export const popupI18n = new PopupI18n();

// DOM加载完成后，初始化并应用翻译
ResourceManager.addEventListener(document, "DOMContentLoaded", () => {
	popupI18n.applyTranslationsToDOM();
});
