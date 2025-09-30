// important/download.js
// Lean, battle-tested downloader utilities for Spicy Jollof (MV3 content world only)

(function () {
  'use strict';

  // ---- helpers: filename templating ----
  function fillZero(str) {
    return str.length === 1 ? '0' + str : str;
  }

  function datetimeFormat(template, datetime) {
    let s = template;
    s = s.replace(/%y%/g, datetime.getFullYear());
    s = s.replace(/%m%/g, fillZero(String(datetime.getMonth() + 1)));
    s = s.replace(/%d%/g, fillZero(String(datetime.getDate())));
    s = s.replace(/%H%/g, fillZero(String(datetime.getHours())));
    s = s.replace(/%M%/g, fillZero(String(datetime.getMinutes())));
    s = s.replace(/%S%/g, fillZero(String(datetime.getSeconds())));
    return s;
  }

  // Default datetime template; instagram.js can override via window.SPICY.datetimeTemplate
  function filenameFormat(template, id, datetime, medianame, postId = Date.now(), mediaIndex = '0') {
    const fmt = (window.SPICY && window.SPICY.datetimeTemplate) || '%y%%m%%d%_%H%%M%%S%';
    let name = template;
    name = name.replace(/%id%/g, id ?? 'unknown');
    name = name.replace(/%datetime%/g, datetimeFormat(fmt, datetime || new Date()));
    name = name.replace(/%medianame%/g, medianame ?? 'media');
    name = name.replace(/%postId%/g, postId);
    name = name.replace(/%mediaIndex%/g, mediaIndex);
    return name;
  }

  // ---- open in new tab ----
  function openResource(url) {
    try {
      console.log('[SpicyJollof] openResource:', url);
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      a.remove();
      tryNotifySW('openCompleted', { url });
    } catch (err) {
      console.error('[SpicyJollof] openResource error:', err);
      tryNotifySW('downloadError', { type: 'open', error: String(err) });
    }
  }

  // ---- force a download for a blob/objectURL ----
  function forceDownload(blobUrl, filename, extension) {
    console.log('[SpicyJollof] forceDownload:', filename, extension);
    let ext = extension || 'bin';
    // Optional jpeg→jpg
    const replaceJpegWithJpg =
      (window.SPICY && window.SPICY.replaceJpegWithJpg) ||
      (window.DOWNLOAD_CONSTANTS && window.DOWNLOAD_CONSTANTS.replaceJpegWithJpg);
    if (replaceJpegWithJpg) ext = ext.replace(/jpeg$/i, 'jpg');

    const a = document.createElement('a');
    a.download = filename + '.' + ext;
    a.href = blobUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();

    tryNotifySW('downloadCompleted', { filename: filename + '.' + ext });
  }

  // ---- main download path (handles blob: and normal URLs) ----
  function downloadResource(url, filename) {
    console.log('[SpicyJollof] downloadResource:', url, filename);

    // blob: urls (usually videos) — save immediately
    if (url && url.startsWith('blob:')) {
      const name = filename || 'video_' + Date.now();
      return forceDownload(url, name, 'mp4');
    }

    // derive filename if omitted
    let name = filename;
    if (!name && url) {
      name = url.split('\\').pop().split('/').pop();
      // strip query
      name = (name || '').split('?')[0] || ('media_' + Date.now());
    }

    // Fetch and save as blob
    fetch(url, {
      mode: 'cors',
      credentials: 'include',
      // headers kept minimal; some hosts dislike custom UA/Origin overrides
    })
      .then((resp) => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.blob();
      })
      .then((blob) => {
        const extension = (blob.type && blob.type.split('/').pop()) || guessExtensionFromUrl(url) || 'bin';
        const blobUrl = URL.createObjectURL(blob);
        forceDownload(blobUrl, name, extension);
        // Revoke soon after to free memory
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
      })
      .catch((e) => {
        console.warn('[SpicyJollof] page fetch blocked; using SW fallback');
        // Ask SW to try a background download as a fallback
        tryNotifySW('downloadViaSW', { url, filename: name });
      });
  }

  // Basic extension guess for when blob.type is empty
  function guessExtensionFromUrl(u) {
    try {
      const clean = (u || '').split('?')[0].toLowerCase();
      if (clean.endsWith('.mp4')) return 'mp4';
      if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return clean.endsWith('.jpeg') ? 'jpeg' : 'jpg';
      if (clean.endsWith('.png')) return 'png';
      if (clean.endsWith('.webm')) return 'webm';
      if (clean.endsWith('.gif')) return 'gif';
    } catch {}
    return null;
  }

  // ---- messaging helper ----
  function tryNotifySW(action, data) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ action, data });
      }
    } catch (err) {
      // swallow; not fatal in content world
    }
  }

  // ---- expose to page (content script world) ----
  window.openResource = openResource;
  window.downloadResource = downloadResource;
  window.filenameFormat = filenameFormat;
  window.datetimeFormat = datetimeFormat;
  window.fillZero = fillZero;
})();
