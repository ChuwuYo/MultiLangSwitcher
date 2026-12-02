import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { backgroundEn, backgroundZh } from "../src/i18n/background-dict.js";
import { debugEn, debugZh } from "../src/i18n/debug-dict.js";
import { detectEn, detectZh } from "../src/i18n/detect-dict.js";
import { popupEn, popupZh } from "../src/i18n/popup-dict.js";
import { AIProviderPresets } from "../src/shared/ai-provider-presets.js";

// i18n 完备性、双语对称性、占位符一致性与孤儿键零容忍测试：
// 1. 直接与间接引用的每个翻译键必须同时存在于对应组件的 en 与 zh 字典
// 2. 每个组件的 en 与 zh 键集合必须完全对称，且每个字典键都必须被对应组件实际引用（零孤儿键）
// 3. 每个键在 en 与 zh 中的 {placeholder} 集合必须完全一致，且与调用处传入的参数严格匹配

const COMPONENTS = {
	popup: { en: popupEn, zh: popupZh },
	debug: { en: debugEn, zh: debugZh },
	detect: { en: detectEn, zh: detectZh },
	background: { en: backgroundEn, zh: backgroundZh },
};

const CONSUMERS = {
	popup: ["src/i18n/popup-i18n.js", "src/popup/**/*.js", "src/shared/shared-update-checker.js"],
	debug: ["src/i18n/debug-i18n.js", "src/debug/**/*.js"],
	detect: ["src/i18n/detect-i18n.js", "src/detect/**/*.js"],
	background: ["src/background/**/*.js"],
};

const HTML_FILES = {
	popup: "src/popup/popup.html",
	debug: "src/debug/debug.html",
	detect: "src/detect/detect.html",
};

const expand = (patterns) => patterns.flatMap((p) => (p.includes("*") ? globSync(p) : [p]));

const extractPlaceholders = (text) => [...String(text || "").matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();

const extractReferencedKeys = (component) => {
	const keys = new Set();
	for (const file of expand(CONSUMERS[component])) {
		const code = readFileSync(file, "utf8");
		// 直接 .t("key") / translate("key") / translateDetect("key")
		for (const match of code.matchAll(/(?:\.t|translateDetect|translate)\(\s*"([a-z0-9_]+)"/g)) {
			keys.add(match[1]);
		}
		// 间接键传递：displayHeaderCheckError / handleCacheOperation / setAIStatus / setAIConfigHint
		for (const match of code.matchAll(/(?:displayHeaderCheckError|handleCacheOperation)\([^,]+,\s*"([a-z0-9_]+)"/g)) {
			keys.add(match[1]);
		}
		for (const match of code.matchAll(/(?:setAIStatus|setAIConfigHint)\(\s*"([a-z0-9_]+)"/g)) {
			keys.add(match[1]);
		}
		// UpdateChecker 通过 sendLocalizedUpdateLog("update_check_failed", ...) 优先消费 popup 字典
		if (component === "popup" && file.endsWith("shared-update-checker.js")) {
			for (const match of code.matchAll(/sendLocalizedUpdateLog\(\s*"([a-z0-9_]+)"/g)) {
				if (match[1] in popupEn) keys.add(match[1]);
			}
		}
		// Debug 日志面板启动消息
		if (component === "debug") {
			for (const match of code.matchAll(/getFallbackTranslation\(\s*"([a-z0-9_]+)"/g)) {
				if (match[1] in debugEn) keys.add(match[1]);
			}
		}
		// 配置/状态对象字段中的翻译键（messageKey / statusKey / errorKey / startKey / successKey / failKey）
		for (const match of code.matchAll(
			/(?:messageKey|statusKey|errorKey|startKey|successKey|failKey)\s*[:=]\s*"([a-z0-9_]+)"/g,
		)) {
			keys.add(match[1]);
		}
		// 三元表达式传入 .t(cond ? "key_a" : "key_b") 或 translate(cond ? "key_a" : "key_b")
		for (const match of code.matchAll(
			/(?:\.t|translateDetect|translate)\([^)]*\?\s*"([a-z0-9_]+)"\s*:\s*"([a-z0-9_]+)"/g,
		)) {
			keys.add(match[1]);
			keys.add(match[2]);
		}
		// dataset.i18n = "key"
		for (const match of code.matchAll(/dataset\.i18n\s*=\s*"([a-z0-9_]+)"/g)) {
			keys.add(match[1]);
		}
		// 共享外部检查链接辅助函数
		if (code.includes("createLocalizedExternalCheckLinks")) {
			keys.add("external_check_prefix");
			keys.add("external_check_or");
			keys.add("external_check_suffix");
		}
	}

	if (component === "detect") {
		for (const preset of Object.values(AIProviderPresets)) {
			if (preset.labelKey) keys.add(preset.labelKey);
			if (preset.descriptionKey) keys.add(preset.descriptionKey);
		}
	}

	const htmlFile = HTML_FILES[component];
	if (htmlFile) {
		const html = readFileSync(htmlFile, "utf8");
		for (const match of html.matchAll(/data-i18n(?:-title|-placeholder|-alt|-aria-label)?="([a-z0-9_]+)"/g)) {
			keys.add(match[1]);
		}
	}
	return keys;
};

describe("i18n key completeness, symmetry, zero-orphan & placeholder integrity", () => {
	for (const [component, { en, zh }] of Object.entries(COMPONENTS)) {
		it(`${component}: every referenced key exists in both en and zh dicts, and no orphan keys exist`, () => {
			const referenced = extractReferencedKeys(component);
			const missing = [];
			for (const key of referenced) {
				if (!(key in en)) missing.push(`${key} (en)`);
				if (!(key in zh)) missing.push(`${key} (zh)`);
			}
			expect(missing).toEqual([]);

			const orphans = Object.keys(en).filter((key) => !referenced.has(key));
			expect(orphans).toEqual([]);
		});

		it(`${component}: en and zh dicts have identical key sets and matching placeholders`, () => {
			const enKeys = Object.keys(en).sort();
			const zhKeys = Object.keys(zh).sort();
			expect(enKeys).toEqual(zhKeys);

			const placeholderMismatches = [];
			for (const key of enKeys) {
				const enParams = extractPlaceholders(en[key]).join(",");
				const zhParams = extractPlaceholders(zh[key]).join(",");
				if (enParams !== zhParams) {
					placeholderMismatches.push(`${key}: en=[${enParams}] vs zh=[${zhParams}]`);
				}
			}
			expect(placeholderMismatches).toEqual([]);
		});

		it(`${component}: every parameterized call matches dictionary placeholders`, () => {
			const callMismatches = [];
			for (const file of expand(CONSUMERS[component])) {
				const code = readFileSync(file, "utf8");
				for (const match of code.matchAll(/(?:\.t|translateDetect|translate)\(\s*"([a-z0-9_]+)"\s*\)/g)) {
					const key = match[1];
					const expected = extractPlaceholders(en[key]);
					if (expected.length > 0) {
						callMismatches.push(`${file}: "${key}" requires {${expected.join(",")}} but was called without params`);
					}
				}
				for (const match of code.matchAll(
					/(?:\.t|translateDetect|translate)\(\s*"([a-z0-9_]+)"\s*,\s*\{([^}]+)\}\s*,?\s*\)/g,
				)) {
					const key = match[1];
					const body = match[2];
					const passedParams = body
						.split(",")
						.map((part) => part.trim().split(":")[0].trim())
						.filter(Boolean)
						.sort();
					const expectedParams = extractPlaceholders(en[key]);
					if (passedParams.join(",") !== expectedParams.join(",")) {
						callMismatches.push(
							`${file}: "${key}" passed {${passedParams.join(",")}} but dict defines {${expectedParams.join(",")}}`,
						);
					}
				}
			}
			expect(callMismatches).toEqual([]);
		});
	}
});
