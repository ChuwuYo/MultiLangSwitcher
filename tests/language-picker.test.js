// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	closeLanguagePicker,
	createLanguagePicker,
	syncLanguagePicker,
	updateLanguagePickerLabels,
} from "../src/shared/language-picker.js";
import { populateLanguageSelect } from "../src/shared/shared-language-options.js";

/** @type {HTMLSelectElement} */
let select;
/** @type {ReturnType<typeof createLanguagePicker>} */
let picker;
let root;
let trigger;
let search;
let list;

const mountPicker = (options = {}) => {
	select = document.createElement("select");
	select.id = "testLanguage";
	document.body.appendChild(select);
	populateLanguageSelect(select, "en-US");
	picker = createLanguagePicker(select, options);
	root = select.nextElementSibling;
	trigger = root.querySelector(".mls-lang-trigger");
	search = root.querySelector(".mls-lang-search");
	list = root.querySelector(".mls-lang-list");
	return picker;
};

const press = (element, key) => {
	element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

const searchFor = (value) => {
	search.value = value;
	search.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(() => {
	Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
		configurable: true,
		writable: true,
		value: vi.fn(),
	});
});

afterEach(() => {
	closeLanguagePicker();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe("LanguagePicker", () => {
	it("mounts on a select and exposes combobox/listbox semantics with deterministic option ids", () => {
		mountPicker({ clearLabel: "Clear search" });
		expect(picker).not.toBeNull();
		expect(select.classList.contains("visually-hidden")).toBe(true);
		expect(select.tabIndex).toBe(-1);
		expect(trigger.id).toBe("testLanguageTrigger");
		expect(trigger.hasAttribute("role")).toBe(false);
		expect(trigger.hasAttribute("aria-controls")).toBe(false);
		expect(search.getAttribute("role")).toBe("combobox");
		expect(search.getAttribute("aria-autocomplete")).toBe("list");
		expect(search.getAttribute("aria-controls")).toBe("testLanguageList");
		expect(search.getAttribute("aria-expanded")).toBe("false");
		expect(search.hasAttribute("aria-activedescendant")).toBe(false);
		expect(root.querySelector(".mls-lang-search-clear").getAttribute("aria-label")).toBe("Clear search");
		expect(list.id).toBe("testLanguageList");
		expect(list.getAttribute("role")).toBe("listbox");
	});

	it("opens and closes via trigger, updating expanded state and active descendant", () => {
		mountPicker();
		const selectedIdx = Array.from(select.options).findIndex((option) => option.value === "en-US");

		trigger.click();
		expect(list.children[selectedIdx].id).toBe(`testLanguageList-opt-${selectedIdx}`);
		expect(list.children[selectedIdx].getAttribute("role")).toBe("option");
		expect(root.classList.contains("is-open")).toBe(true);
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(search.getAttribute("aria-expanded")).toBe("true");
		expect(search.getAttribute("aria-activedescendant")).toBe(`testLanguageList-opt-${selectedIdx}`);
		expect(document.activeElement).toBe(search);

		trigger.click();
		expect(root.classList.contains("is-open")).toBe(false);
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(search.getAttribute("aria-expanded")).toBe("false");
		expect(search.hasAttribute("aria-activedescendant")).toBe(false);
		expect(document.activeElement).toBe(trigger);
	});

	it("filters options by search and tracks the best match", () => {
		mountPicker();
		trigger.click();
		searchFor("de-DE");
		expect(list.querySelectorAll(".mls-lang-item")).toHaveLength(1);
		expect(list.querySelector(".mls-lang-item").dataset.value).toBe("de-DE");
		expect(search.getAttribute("aria-activedescendant")).toBe("testLanguageList-opt-0");

		searchFor("zzzzzz");
		expect(list.querySelectorAll(".mls-lang-item")).toHaveLength(0);
		expect(list.querySelector(".mls-lang-empty").textContent).toBe("No matching language");
		expect(search.hasAttribute("aria-activedescendant")).toBe(false);
	});

	it("supports ArrowDown, ArrowUp, Enter and Escape with active descendant tracking", () => {
		mountPicker();
		const selectedIdx = Array.from(select.options).findIndex((option) => option.value === "en-US");
		const nextIdx = selectedIdx + 1;
		trigger.click();
		press(search, "ArrowDown");
		expect(list.children[nextIdx].classList.contains("is-active")).toBe(true);
		expect(search.getAttribute("aria-activedescendant")).toBe(`testLanguageList-opt-${nextIdx}`);
		press(search, "ArrowUp");
		expect(list.children[selectedIdx].classList.contains("is-active")).toBe(true);
		expect(search.getAttribute("aria-activedescendant")).toBe(`testLanguageList-opt-${selectedIdx}`);

		press(search, "ArrowDown");
		press(search, "Enter");
		expect(select.value).toBe(list.children[nextIdx].dataset.value);
		expect(root.classList.contains("is-open")).toBe(false);
		expect(search.hasAttribute("aria-activedescendant")).toBe(false);

		trigger.click();
		press(search, "Escape");
		expect(root.classList.contains("is-open")).toBe(false);
		expect(search.getAttribute("aria-expanded")).toBe("false");
		expect(search.hasAttribute("aria-activedescendant")).toBe(false);
		expect(document.activeElement).toBe(trigger);
	});

	it("syncs select value changes and dispatches change only when the value changes", () => {
		mountPicker();
		const onChange = vi.fn();
		select.addEventListener("change", onChange);
		select.value = "zh-CN";
		syncLanguagePicker(select);
		expect(trigger.querySelector(".mls-lang-trigger-name").textContent).toContain("简体中文");
		expect(onChange).not.toHaveBeenCalled();

		trigger.click();
		list.querySelector('[data-value="en-US"]').click();
		expect(select.value).toBe("en-US");
		expect(onChange).toHaveBeenCalledTimes(1);

		trigger.click();
		press(search, "Enter");
		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it("updates labels in place, including the clear button accessible label", () => {
		mountPicker({ clearLabel: "Clear" });
		trigger.click();
		updateLanguagePickerLabels(select, {
			searchPlaceholder: "搜索语言或代码...",
			emptyText: "未找到匹配语言",
			placeholderText: "未设置",
			clearLabel: "清空搜索",
		});
		expect(search.placeholder).toBe("搜索语言或代码...");
		expect(search.getAttribute("aria-label")).toBe("搜索语言或代码...");
		expect(root.querySelector(".mls-lang-search-clear").getAttribute("aria-label")).toBe("清空搜索");

		searchFor("zzzzzz");
		expect(list.querySelector(".mls-lang-empty").textContent).toBe("未找到匹配语言");
	});
});
