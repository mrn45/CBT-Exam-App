import test from 'node:test';
import assert from 'node:assert/strict';
import {
  installBrowserPolyfills,
  safeLocalStorageGet,
  safeLocalStorageSet,
  safeLocalStorageRemove,
  getFullscreenElementCompat,
  enterFullscreenCompat,
  exitFullscreenCompat,
  addFullscreenChangeListener
} from './browserCompat';

test('safeLocalStorage helpers fall back to memory when browser storage throws SecurityError', () => {
  const brokenStorage = {
    getItem() {
      throw new Error('SecurityError: storage disabled');
    },
    setItem() {
      throw new Error('QuotaExceededError: private browsing');
    },
    removeItem() {
      throw new Error('SecurityError: storage disabled');
    }
  } as unknown as Storage;

  assert.equal(safeLocalStorageSet('compat_test_key', 'abc123', brokenStorage), false);
  assert.equal(safeLocalStorageGet('compat_test_key', brokenStorage), 'abc123');
  safeLocalStorageRemove('compat_test_key', brokenStorage);
  assert.equal(safeLocalStorageGet('compat_test_key', brokenStorage), null);
});

test('installBrowserPolyfills populates missing ResizeObserver, IntersectionObserver, structuredClone, and matchMedia', () => {
  const legacyWindow: Record<string, any> = {};
  installBrowserPolyfills(legacyWindow);

  assert.equal(typeof legacyWindow.ResizeObserver, 'function');
  assert.equal(typeof legacyWindow.IntersectionObserver, 'function');
  assert.equal(typeof legacyWindow.structuredClone, 'function');
  assert.equal(typeof legacyWindow.matchMedia, 'function');

  const ro = new legacyWindow.ResizeObserver();
  assert.doesNotThrow(() => {
    ro.observe();
    ro.unobserve();
    ro.disconnect();
  });

  const cloned = legacyWindow.structuredClone({ a: 1, b: [2, 3] });
  assert.deepEqual(cloned, { a: 1, b: [2, 3] });
  assert.equal(legacyWindow.matchMedia('(pointer: coarse)').matches, false);
});

test('fullscreen compat helpers support webkit/moz prefixes and non-Promise returns without crashing', () => {
  let entered = false;
  let exited = false;
  const listeners: Record<string, (() => void)[]> = {};

  const mockDoc: any = {
    webkitFullscreenElement: null,
    documentElement: {
      webkitRequestFullscreen() {
        // Older Safari returns undefined instead of a Promise!
        entered = true;
        mockDoc.webkitFullscreenElement = mockDoc.documentElement;
      }
    },
    webkitExitFullscreen() {
      exited = true;
      mockDoc.webkitFullscreenElement = null;
    },
    addEventListener(name: string, fn: () => void) {
      listeners[name] = listeners[name] || [];
      listeners[name].push(fn);
    },
    removeEventListener(name: string, fn: () => void) {
      listeners[name] = (listeners[name] || []).filter((f) => f !== fn);
    }
  };

  let changeCount = 0;
  const unsub = addFullscreenChangeListener(() => {
    changeCount += 1;
  }, mockDoc);

  assert.equal(getFullscreenElementCompat(mockDoc), null);
  assert.doesNotThrow(() => enterFullscreenCompat(mockDoc));
  assert.equal(entered, true);
  assert.equal(getFullscreenElementCompat(mockDoc), mockDoc.documentElement);

  listeners['webkitfullscreenchange']?.forEach((fn) => fn());
  assert.equal(changeCount, 1);

  assert.doesNotThrow(() => exitFullscreenCompat(mockDoc));
  assert.equal(exited, true);
  assert.equal(getFullscreenElementCompat(mockDoc), null);

  unsub();
  assert.equal(listeners['webkitfullscreenchange']?.length, 0);
});
