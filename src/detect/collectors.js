import { fetchHeadersFromEndpoints } from "../shared/header-check-utils.js";
import { md5 } from "../shared/md5.js";
import { ResourceManager } from "../shared/shared-resource-manager.js";
import { STORAGE_KEYS } from "../shared/storage-keys.js";
import { translateDetect } from "./shared.js";

const getBrowserInfo = () => {
	// 扩展页面必然运行在 Chromium 系浏览器，仅保留 Chromium 家族解析；
	// 历史上用于 Firefox/Safari/IE 的 UA 分支在本上下文不可达，已移除
	const ua = navigator.userAgent;
	let browserName = "Chrome";
	let browserVersion = "";
	let fullVersion = "";

	const chromeMatch = ua.match(/(?:^|\W)(?:Headless)?Chrome\/([\d.]+)/);
	if (chromeMatch) {
		fullVersion = chromeMatch[1];
		browserVersion = fullVersion.split(".")[0];
	}

	// Edge / Opera 均在 UA 中附带自有标识
	const variantMatch = ua.match(/\b(OPR|Edge|Edg)\/([\d.]+)/);
	if (variantMatch != null) {
		const browserParts = [variantMatch[1], variantMatch[2].split(".")[0]];
		if (browserParts[0] === "Edge") {
			browserParts[0] = "Edge (Legacy)";
		} else if (browserParts[0].startsWith("Edg")) {
			browserParts[0] = "Edge (Chromium)";
		}
		browserName = browserParts.join(" ").replace("OPR", "Opera");
		browserVersion = browserParts[1];
		fullVersion = variantMatch[2];
	}

	let os = "";
	if (ua.indexOf("Windows") !== -1) os = "Windows";
	if (ua.indexOf("Mac") !== -1) os = "MacOS";
	if (ua.indexOf("X11") !== -1) os = "UNIX";
	if (ua.indexOf("Linux") !== -1) os = "Linux";

	return {
		name: browserName,
		version: browserVersion,
		fullVersion,
		os,
		userAgent: ua,
	};
};

/**
 * 采集 User-Agent Client Hints 高熵值（与 UA 字符串解析结果对照展示）
 * @returns {Promise<Object|null>} 高熵值对象；API 不可用时为 null
 */
const collectUserAgentData = async () => {
	const uaData = /** @type {any} */ (navigator).userAgentData;
	if (!uaData) {
		return null;
	}

	const result = {
		brands: (uaData.brands || []).map((brand) => `${brand.brand} ${brand.version}`),
		mobile: uaData.mobile,
		platform: uaData.platform || "",
	};

	if (typeof uaData.getHighEntropyValues === "function") {
		try {
			const highEntropy = await uaData.getHighEntropyValues([
				"fullVersionList",
				"platformVersion",
				"architecture",
				"bitness",
				"model",
			]);
			result.fullVersionList = (highEntropy.fullVersionList || []).map((brand) => `${brand.brand} ${brand.version}`);
			result.platformVersion = highEntropy.platformVersion || "";
			result.architecture = highEntropy.architecture || "";
			result.bitness = highEntropy.bitness || "";
			result.model = highEntropy.model || "";
		} catch (error) {
			console.warn("Failed to collect UA-CH high entropy values:", error);
		}
	}

	return result;
};

const checkApiSupport = () => [
	{ name: "localStorage", supported: typeof localStorage !== "undefined" },
	{
		name: "sessionStorage",
		supported: typeof sessionStorage !== "undefined",
	},
	{ name: "IndexedDB", supported: !!window.indexedDB },
	{ name: "WebSockets", supported: "WebSocket" in window },
	{
		name: "Promises",
		supported: typeof Promise !== "undefined" && Promise.toString().indexOf("[native code]") !== -1,
	},
	{ name: "fetch API", supported: typeof fetch === "function" },
	{ name: "Service Workers", supported: "serviceWorker" in navigator },
	{
		name: "Intl (Internationalization)",
		supported: typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function",
	},
	{
		name: "URL API (URLSearchParams)",
		supported: typeof URL !== "undefined" && typeof URLSearchParams !== "undefined",
	},
	{ name: "Beacon API", supported: "sendBeacon" in navigator },
	{
		name: "WebRTC (RTCPeerConnection)",
		supported: !!window.RTCPeerConnection,
	},
	{
		name: "WebGL",
		supported: (() => {
			try {
				const canvas = ResourceManager.createCanvasElement();
				const gl = /** @type {WebGLRenderingContext | null} */ (
					window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
				);
				if (gl) {
					gl.getExtension("WEBGL_lose_context")?.loseContext();
				}
				return !!gl;
			} catch (_error) {
				return false;
			}
		})(),
	},
];

export const collectHeaderInfo = async () => {
	try {
		const result = await fetchHeadersFromEndpoints();
		if (!result.success) {
			return {
				status: "error",
				endpoint: "",
				acceptLanguage: null,
				headers: {},
				errorKey: result.error ? undefined : "detection_failed_all_services",
				error: result.error || "",
				attemptedEndpoints: result.attemptedEndpoints || [],
			};
		}

		return {
			status: "ok",
			endpoint: result.endpoint || "",
			acceptLanguage: result.acceptLanguage || null,
			headers: result.headers || {},
			error: "",
			attemptedEndpoints: result.attemptedEndpoints || [],
		};
	} catch (error) {
		console.error(translateDetect("all_attempts_failed"), error);
		return {
			status: "error",
			endpoint: "",
			acceptLanguage: null,
			headers: {},
			error: error?.message || String(error),
			attemptedEndpoints: [],
		};
	}
};

export const collectJsLanguageInfo = () => {
	try {
		return {
			status: "ok",
			language: navigator.language || "N/A",
			languages: Array.isArray(navigator.languages)
				? navigator.languages
				: navigator.languages
					? [navigator.languages]
					: [],
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "N/A",
			timezoneOffset: new Date().getTimezoneOffset(),
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("js_language_detection_failed"), error);
		return {
			status: "error",
			language: "N/A",
			languages: [],
			timezone: "N/A",
			timezoneOffset: 0,
			error: error?.message || String(error),
		};
	}
};

export const collectCanvasFingerprintInfo = () => {
	try {
		const canvas = ResourceManager.createCanvasElement();
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			throw new Error("2D canvas context unavailable");
		}
		const text = "BrowserLeaks,com <canvas> 1.0";
		ctx.textBaseline = "top";
		ctx.font = "14px 'Arial'";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "#f60";
		ctx.fillRect(125, 1, 62, 20);
		ctx.fillStyle = "#069";
		ctx.fillText(text, 2, 15);
		ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
		ctx.fillText(text, 4, 17);

		const dataUrl = canvas.toDataURL();
		return {
			status: "ok",
			hash: md5(dataUrl),
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("canvas_fingerprint_detection_failed"), error);
		return {
			status: "error",
			hash: "",
			error: error?.message || String(error),
		};
	}
};

export const collectWebglFingerprintInfo = () => {
	try {
		const canvas = ResourceManager.createCanvasElement();
		const gl = /** @type {WebGLRenderingContext | null} */ (
			canvas.getContext("webgl") || canvas.getContext("experimental-webgl")
		);
		if (!gl) {
			return {
				status: "unsupported",
				hash: "",
				vendor: "",
				renderer: "",
				version: "",
				shadingLanguageVersion: "",
				errorKey: "webgl_not_supported",
				error: "",
			};
		}

		const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
		const vendor = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || "N/A" : "N/A";
		const renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || "N/A" : "N/A";
		const version = gl.getParameter(gl.VERSION) || "N/A";
		const shadingLanguageVersion = gl.getParameter(gl.SHADING_LANGUAGE_VERSION) || "N/A";

		const fingerprintData = `${vendor} | ${renderer} | ${version} | ${shadingLanguageVersion}`;
		gl.getExtension("WEBGL_lose_context")?.loseContext();
		return {
			status: "ok",
			hash: md5(fingerprintData),
			vendor,
			renderer,
			version,
			shadingLanguageVersion,
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("webgl_fingerprint_detection_failed"), error);
		return {
			status: "error",
			hash: "",
			vendor: "",
			renderer: "",
			version: "",
			shadingLanguageVersion: "",
			error: error?.message || String(error),
		};
	}
};

export const collectAudioFingerprintInfo = async () => {
	try {
		if (
			typeof window === "undefined" ||
			(!window.OfflineAudioContext && !(/** @type {any} */ (window).webkitOfflineAudioContext))
		) {
			return {
				status: "unsupported",
				hash: "",
				errorKey: "audio_not_supported",
				error: "",
			};
		}

		const context = ResourceManager.createOfflineAudioContext(1, 44100, 44100);
		const oscillator = context.createOscillator();
		oscillator.type = "triangle";
		oscillator.frequency.setValueAtTime(10000, context.currentTime);

		const compressor = context.createDynamicsCompressor();
		compressor.threshold.setValueAtTime(-50, context.currentTime);
		compressor.knee.setValueAtTime(40, context.currentTime);
		compressor.ratio.setValueAtTime(12, context.currentTime);
		compressor.attack.setValueAtTime(0, context.currentTime);
		compressor.release.setValueAtTime(0.25, context.currentTime);

		oscillator.connect(compressor);
		compressor.connect(context.destination);
		oscillator.start(0);

		const renderedBuffer = await context.startRendering();
		const bufferData = renderedBuffer.getChannelData(0);
		let sum = 0;
		for (let i = 4500; i < 5000; i++) {
			if (bufferData[i]) {
				sum += Math.abs(bufferData[i]);
			}
		}

		return {
			status: "ok",
			hash: md5(sum.toString()),
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("audio_fingerprint_detection_failed"), error);
		return {
			status: "error",
			hash: "",
			error: error?.message || String(error),
		};
	}
};

export const collectIntlInfo = () => {
	try {
		return {
			status: "ok",
			dateTimeLocale: Intl.DateTimeFormat().resolvedOptions().locale || "N/A",
			numberFormatLocale: Intl.NumberFormat().resolvedOptions().locale || "N/A",
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("intl_api_detection_failed"), error);
		return {
			status: "error",
			dateTimeLocale: "N/A",
			numberFormatLocale: "N/A",
			error: error?.message || String(error),
		};
	}
};

export const collectLocaleFormattingInfo = () => {
	try {
		const collator = Intl.Collator().resolvedOptions();
		const pluralRules = new Intl.PluralRules();
		const pluralSamples = [0, 1, 2, 5].map((n) => `${n}→${pluralRules.select(n)}`);
		const now = new Date(2026, 0, 15, 13, 30, 0);

		return {
			status: "ok",
			collatorLocale: collator.locale || "N/A",
			collation: collator.collation || "N/A",
			caseFirst: collator.caseFirst || "N/A",
			pluralLocale: pluralRules.resolvedOptions().locale || "N/A",
			pluralSamples: pluralSamples.join(", "),
			relativeTimeLocale: new Intl.RelativeTimeFormat().resolvedOptions().locale || "N/A",
			listFormatLocale: new Intl.ListFormat().resolvedOptions().locale || "N/A",
			segmenterLocale: typeof Intl.Segmenter === "function" ? new Intl.Segmenter().resolvedOptions().locale : "N/A",
			dateSample: now.toLocaleString(),
			numberSample: (1234567.89).toLocaleString(),
			currencySample: new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(1234.5),
			sortSample: ["a", "ä", "z"].sort((x, y) => x.localeCompare(y)).join(","),
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("locale_formatting_detection_failed"), error);
		return {
			status: "error",
			error: error?.message || String(error),
		};
	}
};

const IP_GEO_ENDPOINTS = [
	{
		url: "https://ipwhois.app/json/",
		normalize: (data) => {
			if (data?.success !== true) throw new Error(data?.message || "ipwhois.app lookup failed");
			return {
				ip: data.ip || "",
				timezone: data.timezone || "N/A",
				country: data.country || "N/A",
				region: data.region || "",
				city: data.city || "",
				organization: data.org || data.isp || "",
			};
		},
	},
	{
		url: "https://free.freeipapi.com/api/json",
		normalize: (data) => ({
			ip: data?.ipAddress || "",
			timezone: Array.isArray(data?.timeZones) ? data.timeZones[0] : "N/A",
			country: data?.countryName || "N/A",
			region: data?.regionName || "",
			city: data?.cityName || "",
			organization: data?.asnOrganization || "",
		}),
	},
];

export const collectIpTimezoneInfo = async () => {
	const errors = [];
	for (const endpoint of IP_GEO_ENDPOINTS) {
		const controller = ResourceManager.createController();
		const timeoutId = ResourceManager.setTimeout(() => ResourceManager.abortController(controller), 5000);
		try {
			const response = await fetch(endpoint.url, { signal: controller?.signal, cache: "no-store" });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			const data = await response.json();
			const result = endpoint.normalize(data);
			if (!result.timezone || result.timezone === "N/A") {
				throw new Error("no timezone in response");
			}
			return { status: "ok", ...result, error: "" };
		} catch (error) {
			errors.push(`${endpoint.url}: ${error?.message || String(error)}`);
		} finally {
			ResourceManager.clearTimeout(timeoutId);
			ResourceManager.abortController(controller);
		}
	}
	console.warn(translateDetect("ip_timezone_detection_failed"), errors.join("; "));
	return {
		status: "error",
		ip: "",
		timezone: "N/A",
		country: "N/A",
		region: "",
		city: "",
		organization: "",
		error: errors.join("; "),
	};
};

const collectWebRtcIps = () =>
	new Promise((resolve) => {
		const ips = [];
		/** @type {RTCPeerConnection | null} */
		let pc = null;
		/** @type {ReturnType<typeof setTimeout> | null} */
		let timeoutId = null;
		let settled = false;

		const settle = (result) => {
			if (settled) return;
			settled = true;
			if (timeoutId !== null) {
				ResourceManager.clearTimeout(timeoutId);
				timeoutId = null;
			}
			if (pc) {
				ResourceManager.closeRTCPeerConnection(pc);
				pc = null;
			}
			resolve(result);
		};

		try {
			if (typeof ResourceManager.createRTCPeerConnection !== "function") {
				settle({
					ips: [],
					unsupported: true,
					error: translateDetect("webrtc_not_supported"),
					errorKey: "webrtc_not_supported",
				});
				return;
			}

			pc = ResourceManager.createRTCPeerConnection({ iceServers: [] });
			if (!pc) {
				settle({
					ips: [],
					unsupported: true,
					error: translateDetect("webrtc_not_supported"),
					errorKey: "webrtc_not_supported",
				});
				return;
			}

			const peerConnection = pc;
			peerConnection.createDataChannel("");

			peerConnection.onicecandidate = (event) => {
				if (!event?.candidate?.candidate) return;

				const rawAddr = event.candidate.address || event.candidate.candidate.split(" ")[4] || "";
				if (!rawAddr || rawAddr.endsWith(".local")) return;
				const isIPv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(rawAddr);
				const isIPv6 = rawAddr.includes(":") && /^[0-9a-f:.]+$/i.test(rawAddr);
				if ((isIPv4 || isIPv6) && !ips.includes(rawAddr)) {
					ips.push(rawAddr);
				}
			};

			timeoutId = ResourceManager.setTimeout(() => {
				settle({ ips, unsupported: false, error: "" });
			}, 1000);

			peerConnection
				.createOffer()
				.then((offer) => peerConnection.setLocalDescription(offer))
				.catch((error) => {
					console.error(translateDetect("webrtc_setlocaldescription_failed"), error);
					settle({
						ips: [],
						unsupported: false,
						error: error?.message || String(error),
						failed: true,
					});
				});
		} catch (error) {
			console.error("WebRTC collection error:", error);
			settle({
				ips: [],
				unsupported: true,
				error: error?.message || String(error),
				errorKey: "webrtc_not_supported",
			});
		}
	});

export const collectWebRtcInfo = async () => {
	try {
		const result = await collectWebRtcIps();
		if (result?.unsupported) {
			return {
				status: "unsupported",
				ips: [],
				ipLeakDetected: false,
				errorKey: "webrtc_not_supported",
				error: result.error || "",
			};
		}
		if (result?.failed) {
			return {
				status: "error",
				ips: [],
				ipLeakDetected: false,
				error: result.error || "",
			};
		}

		const ips = result?.ips || [];
		return {
			status: ips.length > 0 ? "ok" : "none",
			ips,
			ipLeakDetected: ips.length > 0,
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("webrtc_detection_failed"), error);
		return {
			status: "error",
			ips: [],
			ipLeakDetected: false,
			error: error?.message || String(error),
		};
	}
};

const collectSpeechVoiceSummary = async () => {
	try {
		if (typeof window === "undefined" || typeof window.speechSynthesis?.getVoices !== "function") {
			return { count: 0, languages: [] };
		}

		const speechSynthesis = window.speechSynthesis;
		const summarize = (voices) => {
			const uniqueLangs = [];
			const seen = new Set();
			for (const voice of voices || []) {
				const lang = typeof voice?.lang === "string" ? voice.lang.trim() : "";
				if (lang && !seen.has(lang)) {
					seen.add(lang);
					uniqueLangs.push(lang);
					if (uniqueLangs.length >= 8) break;
				}
			}
			return { count: (voices || []).length, languages: uniqueLangs };
		};

		const initialVoices = speechSynthesis.getVoices() || [];
		if (initialVoices.length > 0) {
			return summarize(initialVoices);
		}

		return await new Promise((resolve) => {
			let settled = false;
			/** @type {ReturnType<typeof setTimeout> | null} */
			let timeoutId = null;

			const settle = () => {
				if (settled) return;
				settled = true;
				if (timeoutId !== null) {
					ResourceManager.clearTimeout(timeoutId);
					timeoutId = null;
				}
				if (typeof speechSynthesis.removeEventListener === "function") {
					speechSynthesis.removeEventListener("voiceschanged", onVoicesChanged);
				}
				try {
					resolve(summarize(speechSynthesis.getVoices() || []));
				} catch (_error) {
					resolve({ count: 0, languages: [] });
				}
			};

			const onVoicesChanged = () => settle();

			if (typeof speechSynthesis.addEventListener === "function") {
				speechSynthesis.addEventListener("voiceschanged", onVoicesChanged, { once: true });
			}

			timeoutId = ResourceManager.setTimeout(() => settle(), 400);
		});
	} catch (_error) {
		return { count: 0, languages: [] };
	}
};

const safeMatchMedia = (query) => {
	try {
		return typeof window !== "undefined" && typeof window.matchMedia === "function"
			? window.matchMedia(query).matches
			: false;
	} catch (_error) {
		return false;
	}
};

export const collectFingerprintInfo = async () => {
	try {
		const nav = /** @type {any} */ (navigator);
		const screenInfo = {
			width: screen.width || 0,
			height: screen.height || 0,
			colorDepth: screen.colorDepth || 0,
			devicePixelRatio: Number(window.devicePixelRatio || 1),
		};
		const device = {
			hardwareConcurrency: typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
			deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
			maxTouchPoints: typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0,
			webdriver: Boolean(navigator.webdriver),
			pdfViewerEnabled: typeof nav.pdfViewerEnabled === "boolean" ? nav.pdfViewerEnabled : null,
		};
		const preferences = {
			colorScheme: safeMatchMedia("(prefers-color-scheme: dark)") ? "dark" : "light",
			reducedMotion: safeMatchMedia("(prefers-reduced-motion: reduce)"),
			colorGamut: safeMatchMedia("(color-gamut: p3)") ? "p3" : "srgb",
			cookieEnabled: Boolean(navigator.cookieEnabled),
			doNotTrack: nav.doNotTrack ?? null,
			globalPrivacyControl: typeof nav.globalPrivacyControl === "boolean" ? nav.globalPrivacyControl : null,
		};
		const speechVoices = await collectSpeechVoiceSummary();

		return {
			status: "ok",
			userAgent: navigator.userAgent || "N/A",
			screen: screenInfo,
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "N/A",
			timezoneOffset: new Date().getTimezoneOffset(),
			device,
			preferences,
			speechVoices,
			error: "",
		};
	} catch (error) {
		console.error(translateDetect("fingerprint_detection_failed"), error);
		return {
			status: "error",
			userAgent: "N/A",
			screen: { width: 0, height: 0, colorDepth: 0, devicePixelRatio: 1 },
			timezone: "N/A",
			timezoneOffset: 0,
			device: null,
			preferences: null,
			speechVoices: { count: 0, languages: [] },
			error: error?.message || String(error),
		};
	}
};

export const collectCompatibilityInfo = async () => ({
	status: "ok",
	browser: getBrowserInfo(),
	uaData: await collectUserAgentData(),
	apiSupport: checkApiSupport(),
});

export const collectExtensionContext = async () => {
	let currentLanguage = "";
	let autoSwitchEnabled = false;

	try {
		if (chrome?.storage?.local?.get) {
			const result = /** @type {{ currentLanguage?: string, autoSwitchEnabled?: boolean }} */ (
				await chrome.storage.local.get([STORAGE_KEYS.CURRENT_LANGUAGE, STORAGE_KEYS.AUTO_SWITCH_ENABLED])
			);
			currentLanguage = result.currentLanguage || "";
			autoSwitchEnabled = !!result.autoSwitchEnabled;
		}
	} catch (error) {
		console.warn("Failed to read extension context:", error);
	}

	let extensionVersion = "unknown";
	try {
		extensionVersion = chrome?.runtime?.getManifest?.().version || "unknown";
	} catch (_error) {}

	return {
		currentLanguage,
		autoSwitchEnabled,
		extensionVersion,
	};
};
