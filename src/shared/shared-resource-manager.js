// 统一的资源管理器 - 仅管理确实需要手动清理的资源
// 1) 定时器/AbortController 需要显式清理
// 2) 事件与消息监听依赖浏览器生命周期自动清理
// 3) RTCPeerConnection 需要显式 close，但不做额外统计

const createResourceManager = () => {
	const trackedTimers = new Set();
	const trackedControllers = new Set();
	const trackedPeerConnections = new Set();

	const trackTimer = (id) => {
		if (id !== null && id !== undefined) {
			trackedTimers.add(id);
			return id;
		}
		return null;
	};

	const clearTimer = (id) => {
		clearTimeout(id);
		clearInterval(id);
		trackedTimers.delete(id);
	};

	/**
	 * @param {AbortController | null | undefined} controller
	 * @returns {AbortController}
	 */
	const addController = (controller) => {
		const target = controller || new AbortController();
		if (target.signal?.aborted) {
			return target;
		}
		trackedControllers.add(target);
		target.signal?.addEventListener?.(
			"abort",
			() => {
				trackedControllers.delete(target);
			},
			{ once: true },
		);
		return target;
	};

	const createController = () => addController(new AbortController());

	const abortController = (controller) => {
		if (!controller || typeof controller.abort !== "function") {
			return;
		}
		trackedControllers.delete(controller);
		if (controller.signal?.aborted) {
			return;
		}
		try {
			controller.abort();
		} catch (_error) {
			// 静默处理
		}
	};

	const getRTCPeerConnectionClass = () => {
		if (typeof RTCPeerConnection !== "undefined") {
			return RTCPeerConnection;
		}
		const webkitRTCPeerConnectionClass = /** @type {any} */ (globalThis).webkitRTCPeerConnection;
		if (typeof webkitRTCPeerConnectionClass !== "undefined") {
			return webkitRTCPeerConnectionClass;
		}
		return null;
	};

	const createRTCPeerConnection = (configuration) => {
		const RTCPeerConnectionClass = getRTCPeerConnectionClass();
		if (!RTCPeerConnectionClass) {
			throw new Error("RTCPeerConnection not supported");
		}

		const peerConnection = new RTCPeerConnectionClass(configuration);
		trackedPeerConnections.add(peerConnection);

		peerConnection.addEventListener("connectionstatechange", () => {
			if (peerConnection.connectionState === "closed" || peerConnection.connectionState === "failed") {
				trackedPeerConnections.delete(peerConnection);
			}
		});

		return peerConnection;
	};

	const closeRTCPeerConnection = (peerConnection) => {
		if (peerConnection && typeof peerConnection.close === "function") {
			try {
				peerConnection.close();
			} catch (_error) {
				// 静默处理
			}
			trackedPeerConnections.delete(peerConnection);
		}
	};

	const createCanvasElement = () => {
		if (typeof document !== "undefined") {
			return document.createElement("canvas");
		}
		throw new Error("Canvas creation not supported in this environment");
	};

	const createOfflineAudioContext = (numberOfChannels, length, sampleRate) => {
		if (typeof window === "undefined") {
			throw new Error("OfflineAudioContext not supported");
		}
		const OfflineAudioContext = window.OfflineAudioContext || /** @type {any} */ (window).webkitOfflineAudioContext;
		if (!OfflineAudioContext) {
			throw new Error("OfflineAudioContext not supported");
		}

		return new OfflineAudioContext(numberOfChannels, length, sampleRate);
	};

	const cleanup = () => {
		trackedTimers.forEach((id) => {
			clearTimeout(id);
			clearInterval(id);
		});
		trackedTimers.clear();

		trackedControllers.forEach((controller) => {
			if (typeof controller.abort === "function" && (!controller.signal || !controller.signal.aborted)) {
				try {
					controller.abort();
				} catch (_error) {
					// 静默处理已abort的控制器
				}
			}
		});
		trackedControllers.clear();

		trackedPeerConnections.forEach((peerConnection) => {
			if (typeof peerConnection.close === "function") {
				try {
					peerConnection.close();
				} catch (_error2) {
					// 静默处理
				}
			}
		});
		trackedPeerConnections.clear();
	};

	return {
		setTimeout: (callback, delay, ...args) => {
			const timerId = setTimeout(() => {
				trackedTimers.delete(timerId);
				callback(...args);
			}, delay);
			return trackTimer(timerId);
		},
		setInterval: (callback, delay, ...args) => trackTimer(setInterval(callback, delay, ...args)),
		clearTimeout: (id) => clearTimer(id),
		clearInterval: (id) => clearTimer(id),

		addTimer: (timerId) => trackTimer(timerId),
		addController,
		createController,
		createAbortController: createController,
		abortController,

		createRTCPeerConnection,
		closeRTCPeerConnection,

		/**
		 * @param {EventTarget | null | undefined} element
		 * @param {string} event
		 * @param {EventListenerOrEventListenerObject | ((event: any) => any)} handler
		 * @param {boolean | AddEventListenerOptions} [options]
		 */
		addEventListener: (element, event, handler, options = undefined) => {
			if (element && typeof element.addEventListener === "function") {
				element.addEventListener(event, /** @type {EventListenerOrEventListenerObject} */ (handler), options);
			}
			return null;
		},

		addMessageListener: (callback) => {
			if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
				chrome.runtime.onMessage.addListener(callback);
				return { type: "messageListener", callback, addedAt: Date.now() };
			}
			return null;
		},

		createCanvasElement,
		createOfflineAudioContext,

		cleanup,
	};
};

export const ResourceManager = createResourceManager();
