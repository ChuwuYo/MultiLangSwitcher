import { registerI18nInstance } from "../shared/shared-utils.js";
import { detectI18n } from "../i18n/detect-i18n.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import {
	collectAudioFingerprintInfo,
	collectCanvasFingerprintInfo,
	collectCompatibilityInfo,
	collectExtensionContext,
	collectFingerprintInfo,
	collectHeaderInfo,
	collectIpTimezoneInfo,
	collectLocaleFormattingInfo,
	collectIntlInfo,
	collectJsLanguageInfo,
	collectWebglFingerprintInfo,
	collectWebRtcInfo,
} from "./collectors.js";
import {
	addRefreshButton,
	renderAudioFingerprintInfo,
	renderCanvasFingerprintInfo,
	renderCompatibilityInfo,
	renderFingerprintInfo,
	renderLocaleFormattingInfo,
	renderHeaderInfo,
	renderIntlInfo,
	renderJsLanguageInfo,
	renderWebglFingerprintInfo,
	renderWebRtcInfo,
} from "./renderers.js";
import { createMessageId, getUiLanguage, translateDetect } from "./shared.js";
import {
	buildDetectionSnapshot,
	commitDetectionSnapshot,
	finishDetectionRun,
	getDetectionRunInFlight,
	getLatestDetectionSnapshot,
	getLatestSnapshotVersion,
	isDetectionRunning,
	setDetectionRunInFlight,
} from "./snapshot.js";

registerI18nInstance("detect", detectI18n);

/** @type {Record<string, any> | null} */
let lastRawDetectionResults = null;

const renderDetectionResults = (results) => {
	if (!results) return;
	renderHeaderInfo(results.headerInfo);
	renderJsLanguageInfo(results.jsLanguageInfo);
	renderIntlInfo(results.intlInfo);
	renderWebRtcInfo(results.webRtcInfo);
	renderFingerprintInfo(results.fingerprintInfo, results.ipTimezoneInfo);
	renderLocaleFormattingInfo(results.localeFormattingInfo);
	renderCanvasFingerprintInfo(results.canvasFingerprintInfo);
	renderWebglFingerprintInfo(results.webglFingerprintInfo);
	renderAudioFingerprintInfo(results.audioFingerprintInfo);
	renderCompatibilityInfo(results.compatibilityInfo);
};

/**
 * 原地切换界面语言时，基于已缓存的最近一次采集结果即时重绘全部检测卡片，无需重新发起网络请求
 */
export const rerenderLatestDetectionResults = () => {
	if (lastRawDetectionResults) {
		renderDetectionResults(lastRawDetectionResults);
		const latestSnapshot = getLatestDetectionSnapshot();
		if (latestSnapshot?.meta) {
			latestSnapshot.meta.uiLanguage = getUiLanguage();
		}
	}
};

export const DetectPageContext = {
	getUiLanguage,
	translate: translateDetect,
	createMessageId,
	getLatestSnapshot: getLatestDetectionSnapshot,
	getLatestSnapshotVersion,
	isDetectionRunning,
	runAllDetections: () => runAllDetections(),
	rerenderLatestDetectionResults,
};

const runAllDetections = async () => {
	const inFlight = getDetectionRunInFlight();
	if (inFlight) {
		return inFlight;
	}

	const runPromise = (async () => {
		const extensionContextPromise = collectExtensionContext();
		const headerInfoPromise = collectHeaderInfo();
		const webRtcInfoPromise = collectWebRtcInfo();
		const audioFingerprintInfoPromise = collectAudioFingerprintInfo();

		const jsLanguageInfo = collectJsLanguageInfo();
		const intlInfo = collectIntlInfo();
		const fingerprintInfoPromise = collectFingerprintInfo();
		const localeFormattingInfo = collectLocaleFormattingInfo();
		const ipTimezoneInfoPromise = collectIpTimezoneInfo();
		const canvasFingerprintInfo = collectCanvasFingerprintInfo();
		const webglFingerprintInfo = collectWebglFingerprintInfo();
		const compatibilityInfoPromise = collectCompatibilityInfo();

		const [
			extensionContext,
			headerInfo,
			webRtcInfo,
			audioFingerprintInfo,
			fingerprintInfo,
			compatibilityInfo,
			ipTimezoneInfo,
		] = await Promise.all([
			extensionContextPromise,
			headerInfoPromise,
			webRtcInfoPromise,
			audioFingerprintInfoPromise,
			fingerprintInfoPromise,
			compatibilityInfoPromise,
			ipTimezoneInfoPromise,
		]);

		const rawResults = {
			extensionContext,
			headerInfo,
			jsLanguageInfo,
			intlInfo,
			webRtcInfo,
			fingerprintInfo,
			localeFormattingInfo,
			ipTimezoneInfo,
			canvasFingerprintInfo,
			webglFingerprintInfo,
			audioFingerprintInfo,
			compatibilityInfo,
		};
		lastRawDetectionResults = rawResults;
		renderDetectionResults(rawResults);

		const snapshot = buildDetectionSnapshot(rawResults);

		return commitDetectionSnapshot(snapshot);
	})()
		.catch((error) => {
			console.error("Detection run failed:", error);
			throw error;
		})
		.finally(() => {
			finishDetectionRun();
		});

	setDetectionRunInFlight(runPromise);
	return runPromise;
};

ResourceManager.addEventListener(window, "DOMContentLoaded", () => {
	addRefreshButton(runAllDetections);
	ResourceManager.setTimeout(() => {
		runAllDetections().catch(() => {});
	}, 1000);
});
