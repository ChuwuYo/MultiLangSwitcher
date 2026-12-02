import { BaseI18n } from "../shared/shared-i18n-base.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { AIProviderPresets, AIProviderPresetUtils } from "../shared/ai-provider-presets.js";
import { detectEn, detectZh } from "./detect-dict.js";

/**
 * 检测页面国际化类
 * 继承基础国际化类，专门用于 detect 页面
 */
class DetectI18n extends BaseI18n {
	constructor() {
		super("detect", false, { en: detectEn, zh: detectZh });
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
		document.title = this.t("title");

		const aiDiagnosisSubtitle = /** @type {HTMLElement | null} */ (document.querySelector("#aiDiagnosisSubtitle"));
		if (aiDiagnosisSubtitle) {
			aiDiagnosisSubtitle.textContent = "";
			aiDiagnosisSubtitle.classList.add("d-none");
		}

		const aiProviderSelect = /** @type {HTMLSelectElement | null} */ (document.querySelector("#aiProviderSelect"));
		if (aiProviderSelect) {
			AIProviderPresetUtils.populateSelectOptions(aiProviderSelect, (key) => this.t(key));
		}

		const aiProviderDescription = /** @type {HTMLElement | null} */ (document.querySelector("#aiProviderDescription"));
		if (aiProviderDescription) {
			const providerKey = aiProviderSelect?.value || "openrouter";
			const preset = AIProviderPresets?.[providerKey];
			aiProviderDescription.textContent = preset?.descriptionKey ? this.t(preset.descriptionKey) : "";
		}

		const aiApiKeyInput = /** @type {HTMLInputElement | null} */ (document.querySelector("#aiApiKeyInput"));
		const aiApiKeyToggle = /** @type {HTMLElement | null} */ (document.querySelector("#aiApiKeyToggle"));
		if (aiApiKeyToggle && aiApiKeyInput) {
			const isHidden = aiApiKeyInput.type === "password";
			aiApiKeyToggle.textContent = this.t(isHidden ? "ai_api_key_toggle_show" : "ai_api_key_toggle_hide");
		}

		const aiUserInput = /** @type {HTMLInputElement | null} */ (document.querySelector("#aiUserInput"));
		if (aiUserInput) {
			aiUserInput.setAttribute("aria-label", this.t("ai_user_input_label"));
		}

		const aiChatMessages = /** @type {HTMLElement | null} */ (document.querySelector("#aiChatMessages"));
		if (aiChatMessages && !aiChatMessages.querySelector("[data-message-id]")) {
			aiChatMessages.textContent = this.t("ai_chat_placeholder");
		}

		const aiChatStatus = /** @type {HTMLElement | null} */ (document.querySelector("#aiChatStatus"));
		if (aiChatStatus && !aiChatStatus.dataset.i18nKey) {
			aiChatStatus.textContent = "";
		}

		const aiConfigHint = /** @type {HTMLElement | null} */ (document.querySelector("#aiConfigHint"));
		if (aiConfigHint && !aiConfigHint.dataset.i18nKey) {
			aiConfigHint.textContent = "";
		}
	}
}

export const detectI18n = new DetectI18n();

// DOM加载完成后，初始化并应用翻译
ResourceManager.addEventListener(document, "DOMContentLoaded", () => {
	detectI18n.applyTranslationsToDOM();
});
