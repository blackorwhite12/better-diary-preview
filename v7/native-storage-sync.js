(function () {
  'use strict';

  const SOURCE_SNAPSHOT_KEY = 'better-diary-source-snapshot-v1';
  const WEB_SNAPSHOT_KEY = 'better-diary-web-snapshot-v1';
  const IMPORT_MARKER = 'better-diary-remote-import-v4';
  const LOCAL_WEB_IMPORT_MARKER = 'better-diary-web-to-local-import-v1';
  const native = window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform();
  if (!native) return;

  const Preferences = window.Capacitor.registerPlugin('Preferences');
  const remote = /^https?:$/.test(location.protocol);
  let mirrorTimer = 0;
  let mirroring = false;

  function readLocalStorage() {
    const values = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key) values[key] = localStorage.getItem(key);
    }
    return values;
  }

  async function mirrorToNative() {
    if (mirroring) return;
    mirroring = true;
    clearTimeout(mirrorTimer);
    try {
      const snapshot = {
        version: 2,
        origin: location.origin,
        savedAt: new Date().toISOString(),
        values: readLocalStorage()
      };
      await Preferences.set({
        key: remote ? WEB_SNAPSHOT_KEY : SOURCE_SNAPSHOT_KEY,
        value: JSON.stringify(snapshot)
      });
      document.documentElement.dataset.diaryStorageSync = 'ready';
    } catch (error) {
      document.documentElement.dataset.diaryStorageSync = 'error';
      console.error('日记原生备份失败', error);
    } finally {
      mirroring = false;
    }
  }

  function scheduleMirror() {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(mirrorToNative, 700);
  }

  async function restoreFromNative() {
    if (localStorage.getItem(IMPORT_MARKER)) return false;
    const result = await Preferences.get({ key: SOURCE_SNAPSHOT_KEY });
    if (!result || !result.value) return false;
    const snapshot = JSON.parse(result.value);
    const values = snapshot && snapshot.values;
    if (!values || typeof values !== 'object') return false;
    localStorage.clear();
    Object.keys(values).forEach(key => {
      const value = values[key];
      if (typeof value === 'string') localStorage.setItem(key, value);
    });
    localStorage.setItem(IMPORT_MARKER, new Date().toISOString());
    return true;
  }

  async function restoreWebSnapshotToLocal() {
    if (localStorage.getItem(LOCAL_WEB_IMPORT_MARKER)) return false;
    try {
      const result = await Preferences.get({ key: WEB_SNAPSHOT_KEY });
      if (!result || !result.value) return false;
      const snapshot = JSON.parse(result.value);
      const values = snapshot && snapshot.values;
      if (!values || typeof values['better-diary-local-v1'] !== 'string') return false;
      const currentRaw = localStorage.getItem('better-diary-local-v1');
      if (currentRaw) {
        let currentTime = 0, remoteTime = 0;
        try { currentTime = Date.parse(JSON.parse(currentRaw).updatedAt || '') || 0; } catch (_) {}
        try { remoteTime = Date.parse(JSON.parse(values['better-diary-local-v1']).updatedAt || '') || 0; } catch (_) {}
        if (currentTime && currentTime >= remoteTime) return false;
      }
      localStorage.clear();
      Object.keys(values).forEach(key => {
        const value = values[key];
        if (typeof value === 'string') localStorage.setItem(key, value);
      });
      localStorage.setItem(LOCAL_WEB_IMPORT_MARKER, new Date().toISOString());
      return true;
    } catch (error) {
      console.error('旧版在线数据迁移失败', error);
      return false;
    }
  }

  function watchStorageChanges() {
    const setItem = Storage.prototype.setItem;
    const removeItem = Storage.prototype.removeItem;
    const clear = Storage.prototype.clear;
    Storage.prototype.setItem = function (key, value) {
      const result = setItem.call(this, key, value);
      if (this === window.localStorage) scheduleMirror();
      return result;
    };
    Storage.prototype.removeItem = function (key) {
      const result = removeItem.call(this, key);
      if (this === window.localStorage) scheduleMirror();
      return result;
    };
    Storage.prototype.clear = function () {
      const result = clear.call(this);
      if (this === window.localStorage) scheduleMirror();
      return result;
    };
  }

  async function init() {
    if (remote && await restoreFromNative()) {
      location.reload();
      return;
    }
    if (!remote && await restoreWebSnapshotToLocal()) {
      location.reload();
      return;
    }
    watchStorageChanges();
    if (!remote) await mirrorToNative();
    else scheduleMirror();
    console.info('叨叨日记原生存储同步已启动', { remote });
  }

  init().catch(error => {
    document.documentElement.dataset.diaryStorageSync = 'error';
    console.error('日记原生存储同步失败', error);
  });
})();
