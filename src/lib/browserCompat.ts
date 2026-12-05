/**
 * Cross-browser and older-device compatibility utilities & lightweight polyfills.
 * Ensures the CBT app runs cleanly across Android WebView, iOS Safari, Chrome,
 * Firefox, Edge, Samsung Internet, and restricted/private browsing contexts.
 */

const memoryStorage = new Map<string, string>();

/**
 * Installs lightweight ES & Web API polyfills only when missing on older browsers.
 * Safe to call multiple times (idempotent) and in both browser and Node environments.
 */
export function installBrowserPolyfills(globalObj: any = typeof window !== 'undefined' ? window : globalThis): void {
  if (!globalObj) return;

  // globalThis fallback for Safari < 12.1 / Chrome < 71
  if (typeof globalObj.globalThis === 'undefined') {
    try {
      globalObj.globalThis = globalObj;
    } catch {
      // Ignore read-only global
    }
  }

  // Object.hasOwn (Chrome < 93, Safari < 15.4, Firefox < 92)
  if (typeof Object.hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      value: (obj: object, prop: PropertyKey) =>
        Object.prototype.hasOwnProperty.call(obj, prop),
      configurable: true,
      writable: true
    });
  }

  // Array.prototype.at (Chrome < 92, Safari < 15.4, Firefox < 90)
  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value: function at<T>(this: T[], index: number): T | undefined {
        const len = this.length;
        const n = Math.trunc(index) || 0;
        const k = n < 0 ? len + n : n;
        if (k < 0 || k >= len) return undefined;
        return this[k];
      },
      configurable: true,
      writable: true
    });
  }

  // String.prototype.at (Chrome < 92, Safari < 15.4, Firefox < 90)
  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      value: function at(this: string, index: number): string | undefined {
        const len = this.length;
        const n = Math.trunc(index) || 0;
        const k = n < 0 ? len + n : n;
        if (k < 0 || k >= len) return undefined;
        return this.charAt(k);
      },
      configurable: true,
      writable: true
    });
  }

  // String.prototype.replaceAll (Chrome < 85, Safari < 13.1, Firefox < 77)
  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      value: function replaceAll(
        this: string,
        search: string | RegExp,
        replacement: string | ((substring: string, ...args: any[]) => string)
      ): string {
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError('String.prototype.replaceAll called with a non-global RegExp argument');
          }
          return this.replace(search, replacement as any);
        }
        const searchStr = String(search);
        if (searchStr === '') {
          const rep = typeof replacement === 'function' ? replacement('', 0, this) : String(replacement);
          return rep + this.split('').join(rep) + rep;
        }
        if (typeof replacement === 'function') {
          const escaped = searchStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return this.replace(new RegExp(escaped, 'g'), replacement as any);
        }
        return this.split(searchStr).join(String(replacement));
      },
      configurable: true,
      writable: true
    });
  }

  // Promise.allSettled (Chrome < 76, Safari < 13, Firefox < 71)
  if (typeof Promise.allSettled !== 'function') {
    Promise.allSettled = function allSettled<T>(promises: Iterable<T | PromiseLike<T>>): Promise<PromiseSettledResult<Awaited<T>>[]> {
      return Promise.all(
        Array.from(promises).map((p) =>
          Promise.resolve(p).then(
            (value) => ({ status: 'fulfilled' as const, value: value as Awaited<T> }),
            (reason) => ({ status: 'rejected' as const, reason })
          )
        )
      );
    };
  }

  // structuredClone (Chrome < 98, Safari < 15.4, Firefox < 94)
  if (typeof globalObj.structuredClone !== 'function') {
    globalObj.structuredClone = <T>(value: T): T => {
      if (value === null || typeof value !== 'object') return value;
      try {
        return JSON.parse(JSON.stringify(value));
      } catch {
        return Array.isArray(value) ? ([...value] as unknown as T) : ({ ...value } as T);
      }
    };
  }

  // AbortSignal.timeout (Chrome < 103, Safari < 16, Firefox < 100)
  if (typeof globalObj.AbortSignal === 'function' && typeof globalObj.AbortSignal.timeout !== 'function') {
    globalObj.AbortSignal.timeout = (ms: number) => {
      const controller = new globalObj.AbortController();
      setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // Ignore
        }
      }, ms);
      return controller.signal;
    };
  }

  // ResizeObserver no-op fallback (iOS Safari < 13.4, Chrome < 64, old WebViews)
  if (typeof globalObj.ResizeObserver === 'undefined') {
    globalObj.ResizeObserver = class ResizeObserverFallback {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }

  // IntersectionObserver no-op fallback (Safari < 12.1, old WebViews)
  if (typeof globalObj.IntersectionObserver === 'undefined') {
    globalObj.IntersectionObserver = class IntersectionObserverFallback {
      root = null;
      rootMargin = '';
      thresholds = [];
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }

  // matchMedia fallback for legacy embedded WebViews
  if (typeof globalObj.matchMedia !== 'function') {
    globalObj.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      }
    });
  }
}

/**
 * Safe localStorage getter with in-memory fallback (immune to Safari Private Mode / WebView SecurityError).
 */
export function safeLocalStorageGet(key: string, storage?: Storage | null): string | null {
  try {
    const store = storage !== undefined ? storage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (store) {
      const val = store.getItem(key);
      if (val !== null) return val;
    }
  } catch {
    // Fallback to memory storage
  }
  return memoryStorage.has(key) ? memoryStorage.get(key)! : null;
}

/**
 * Safe localStorage setter with in-memory fallback.
 */
export function safeLocalStorageSet(key: string, value: string, storage?: Storage | null): boolean {
  memoryStorage.set(key, value);
  try {
    const store = storage !== undefined ? storage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (store) {
      store.setItem(key, value);
      return true;
    }
  } catch {
    // Kept in memoryStorage fallback
  }
  return false;
}

/**
 * Safe localStorage remover with in-memory fallback.
 */
export function safeLocalStorageRemove(key: string, storage?: Storage | null): void {
  memoryStorage.delete(key);
  try {
    const store = storage !== undefined ? storage : (typeof window !== 'undefined' ? window.localStorage : null);
    if (store) {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage restriction
  }
}

/**
 * Copies text across both modern HTTPS browsers (Clipboard API) and older / HTTP LAN browsers (execCommand fallback).
 */
export async function safeCopyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to textarea copy below
  }

  try {
    if (typeof document !== 'undefined' && document.body) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return Boolean(copied);
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Returns the active fullscreen element across W3C, WebKit (Safari/iOS), Moz (Firefox), and MS prefixes.
 */
export function getFullscreenElementCompat(docObj: any = typeof document !== 'undefined' ? document : null): Element | null {
  if (!docObj) return null;
  return (
    docObj.fullscreenElement ||
    docObj.webkitFullscreenElement ||
    docObj.mozFullScreenElement ||
    docObj.msFullscreenElement ||
    null
  );
}

/**
 * Safely requests fullscreen mode across all vendor prefixes and handles both Promise and void return types.
 */
export function enterFullscreenCompat(docObj: any = typeof document !== 'undefined' ? document : null): void {
  if (!docObj || getFullscreenElementCompat(docObj)) return;
  const el = docObj.documentElement;
  if (!el) return;
  const req =
    el.requestFullscreen ||
    el.webkitRequestFullscreen ||
    el.mozRequestFullScreen ||
    el.msRequestFullscreen;
  if (typeof req !== 'function') return;
  try {
    const result = req.call(el);
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        // Blocked by browser policy or iframe; continue cleanly
      });
    }
  } catch {
    // Unsupported or blocked
  }
}

/**
 * Safely exits fullscreen mode across all vendor prefixes and handles both Promise and void return types.
 */
export function exitFullscreenCompat(docObj: any = typeof document !== 'undefined' ? document : null): void {
  if (!docObj || !getFullscreenElementCompat(docObj)) return;
  const exit =
    docObj.exitFullscreen ||
    docObj.webkitExitFullscreen ||
    docObj.mozCancelFullScreen ||
    docObj.msExitFullscreen;
  if (typeof exit !== 'function') return;
  try {
    const result = exit.call(docObj);
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore
  }
}

/**
 * Subscribes to fullscreenchange events across all vendor prefixes and returns an unsubscribe function.
 */
export function addFullscreenChangeListener(
  handler: () => void,
  docObj: any = typeof document !== 'undefined' ? document : null
): () => void {
  if (!docObj || typeof docObj.addEventListener !== 'function') {
    return () => {};
  }
  const events = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'];
  events.forEach((evt) => docObj.addEventListener(evt, handler));
  return () => {
    events.forEach((evt) => docObj.removeEventListener(evt, handler));
  };
}
