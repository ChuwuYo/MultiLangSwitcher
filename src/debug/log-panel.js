// debug/log-panel.js - 日志面板渲染与过滤器

import { MessageTypes } from "../shared/message-types.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { getFallbackTranslation } from "../shared/shared-utils.js";

/** @type {HTMLElement | null} */
let logOutput = null;

const VALID_LOG_TYPES = new Set(["info", "warning", "error", "success"]);
const MAX_LOG_ENTRIES = 500;

/** @type {Array<{ timestamp: string, message: string, logType: string }>} */
let allLogMessages = [];

const createLogElement = (logEntry) => {
	const logElement = document.createElement("div");
	logElement.classList.add(`log-${logEntry.logType}`);
	logElement.textContent = `[${logEntry.timestamp}] ${logEntry.message}`;
	return logElement;
};

/**
 * 添加日志消息到UI并存储
 * @param {string} message - 日志消息内容
 * @param {string} logType - 日志类型 (info, warning, error, success)
 */
export const addLogMessage = (message, logType = "info") => {
	const safeType = VALID_LOG_TYPES.has(logType) ? logType : "info";
	const timestamp = new Date().toLocaleTimeString();
	const logEntry = { timestamp, message: String(message ?? ""), logType: safeType };
	allLogMessages.push(logEntry);
	let trimmed = false;
	if (allLogMessages.length > MAX_LOG_ENTRIES) {
		allLogMessages = allLogMessages.slice(-MAX_LOG_ENTRIES);
		trimmed = true;
	}
	if (!logOutput || !logFilterCheckboxes) {
		return;
	}
	if (trimmed) {
		renderLogs();
	} else if (getActiveFilters().includes(safeType)) {
		logOutput.appendChild(createLogElement(logEntry));
	}
	logOutput.scrollTop = logOutput.scrollHeight;
};

// 根据当前过滤器渲染日志
const renderLogs = () => {
	if (!logOutput || !logFilterCheckboxes) {
		return;
	}
	const activeFilters = getActiveFilters();
	const fragment = document.createDocumentFragment();
	allLogMessages.forEach((logEntry) => {
		if (activeFilters.includes(logEntry.logType)) {
			fragment.appendChild(createLogElement(logEntry));
		}
	});
	logOutput.replaceChildren(fragment);
};

/** @type {{ info: HTMLInputElement, warning: HTMLInputElement, error: HTMLInputElement, success: HTMLInputElement } | null} */
let logFilterCheckboxes = null;

/**
 * 获取当前选中的日志类型过滤器
 * @returns {string[]} - 激活的日志类型数组
 */
const getActiveFilters = () => {
	if (!logFilterCheckboxes) return [];
	const filters = [];
	if (logFilterCheckboxes.info?.checked) filters.push("info");
	if (logFilterCheckboxes.warning?.checked) filters.push("warning");
	if (logFilterCheckboxes.error?.checked) filters.push("error");
	if (logFilterCheckboxes.success?.checked) filters.push("success");
	return filters;
};

/**
 * 初始化日志面板：缓存 DOM 引用并绑定消息监听、清除按钮与过滤器事件
 */
export const initLogPanel = () => {
	logOutput = document.getElementById("logOutput");
	const clearLogsBtn = document.getElementById("clearLogsBtn");

	logFilterCheckboxes = {
		info: /** @type {HTMLInputElement} */ (document.getElementById("filterInfo")),
		warning: /** @type {HTMLInputElement} */ (document.getElementById("filterWarning")),
		error: /** @type {HTMLInputElement} */ (document.getElementById("filterError")),
		success: /** @type {HTMLInputElement} */ (document.getElementById("filterSuccess")),
	};

	// 监听来自扩展前端页面（如 popup）的日志消息，基于结构化 source 标识忽略后台自发日志
	ResourceManager.addMessageListener((request) => {
		if (!request || request.type !== MessageTypes.DEBUG_LOG || typeof request.message !== "string") return;

		if (request.source !== "background") {
			addLogMessage(request.message, request.logType);
		}
	});

	ResourceManager.addEventListener(clearLogsBtn, "click", () => {
		allLogMessages = [];
		renderLogs();
	});

	Object.values(logFilterCheckboxes).forEach((checkbox) => {
		ResourceManager.addEventListener(checkbox, "change", renderLogs);
	});

	addLogMessage(getFallbackTranslation("debug_log_started"), "info");
	renderLogs();
};
