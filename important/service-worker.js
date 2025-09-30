// important/service-worker.js
// MV3 background (service worker) for Spicy Jollof

// -- constants
const IG_MATCH = '*://*.instagram.com/*';
const CTX_IDS = {
  DOWNLOAD: 'sg_ctx_download',
  OPEN: 'sg_ctx_open',
  COPY: 'sg_ctx_copy',
};

// -- helpers
async function getActiveIGTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true, url: [IG_MATCH] });
  return tab;
}

function directDownload(url, filename) {
  if (!url) return;
  chrome.downloads.download(
    {
      url,
      filename,
      conflictAction: 'uniquify',
      saveAs: false,
    },
    (id) => {
      if (chrome.runtime.lastError) {
        console.warn('[SW] directDownload error:', chrome.runtime.lastError.message);
      } else {
        console.log('[SW] directDownload started id=', id, 'url=', url);
      }
    }
  );
}

async function copyTextIntoPage(tabId, text) {
  if (!text) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (t) => navigator.clipboard.writeText(t),
      args: [text],
    });
    console.log('[SW] Copied to clipboard via page context.');
  } catch (e) {
    console.warn('[SW] copyTextIntoPage failed:', e);
  }
}

// -- install/activate: rebuild menus fresh to avoid dupes
chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.contextMenus.removeAll();
  } catch (_) {}
  chrome.contextMenus.create({
    id: CTX_IDS.DOWNLOAD,
    title: 'Download Instagram Media',
    contexts: ['image', 'video', 'link', 'page', 'frame'],
    documentUrlPatterns: [IG_MATCH],
  });
  chrome.contextMenus.create({
    id: CTX_IDS.OPEN,
    title: 'Open Media in New Tab',
    contexts: ['image', 'video', 'link', 'page', 'frame'],
    documentUrlPatterns: [IG_MATCH],
  });
  chrome.contextMenus.create({
    id: CTX_IDS.COPY,
    title: 'Copy Media URL',
    contexts: ['image', 'video', 'link', 'page', 'frame'],
    documentUrlPatterns: [IG_MATCH],
  });

  // badge baseline
  chrome.action.setBadgeBackgroundColor({ color: '#1e90ff' });
  chrome.action.setBadgeText({ text: '' });
});

// -- context menus with smart fallbacks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const src = info.srcUrl || info.linkUrl;
  const tabId = tab?.id;

  if (info.menuItemId === CTX_IDS.DOWNLOAD) {
    if (src) {
      console.log('[SW][CTX] direct download via srcUrl/linkUrl:', src);
      return directDownload(src);
    }
    if (tabId) {
      console.log('[SW][CTX] no srcUrl; messaging content for contextDownload');
      chrome.tabs.sendMessage(tabId, { action: 'contextDownload' }).catch(() => {});
    }
  }

  if (info.menuItemId === CTX_IDS.OPEN) {
    if (src && tabId) {
      console.log('[SW][CTX] open via executeScript:', src);
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          func: (u) => {
            const a = document.createElement('a');
            a.href = u;
            a.target = '_blank';
            document.body.appendChild(a);
            a.click();
            a.remove();
          },
          args: [src],
        });
      } catch (e) {
        console.warn('[SW][CTX] open failed:', e);
      }
      return;
    }
    if (tabId) {
      console.log('[SW][CTX] no srcUrl; messaging content for contextOpen');
      chrome.tabs.sendMessage(tabId, { action: 'contextOpen' }).catch(() => {});
    }
  }

  if (info.menuItemId === CTX_IDS.COPY) {
    if (tabId && src) {
      console.log('[SW][CTX] copy src via executeScript');
      await copyTextIntoPage(tabId, src);
      return;
    }
    if (tabId) {
      console.log('[SW][CTX] ask content to provide href to copy');
      chrome.tabs.sendMessage(tabId, { action: 'contextCopy' }).catch(() => {});
    }
  }
});

// -- keyboard commands
chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveIGTab();
  if (!tab?.id) return;
  const map = {
    'download-media': 'downloadMedia',
    'open-media': 'openMedia',
    'next-media': 'nextMedia',
    'prev-media': 'prevMedia',
  };
  const action = map[command];
  if (!action) return;
  try {
    console.log('[SW] command ->', action);
    await chrome.tabs.sendMessage(tab.id, { action });
  } catch (e) {
    console.warn('[SW] command sendMessage failed:', e);
  }
});

// -- messages from content/popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const { action, data } = msg || {};
  
  if (action === 'downloadViaSW') {
    console.log('[SW] downloadViaSW fallback:', data);
    if (data?.url) directDownload(data.url, data.filename);
  } else if (action === 'getSettings') {
    // Handle settings request from content script
    chrome.storage.sync.get({
      downloadMode: true,
      theme: 'voidstorm',
      customColors: {
        primary: '#7b68ee',
        accent: '#4a90e2',
        glow: '#00ffff'
      },
      appliedTheme: null
    }).then(settings => {
      sendResponse(settings);
    }).catch(error => {
      console.error('[SW] Failed to get settings:', error);
      sendResponse({ downloadMode: true });
    });
    return true; // Keep message channel open for async response
  } else if (action === 'updateBadge') {
    // Don't show ON/OFF - just clear badge or show download count
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setBadgeBackgroundColor({ color: '#4CAF50' });
  } else if (action === 'trackUserAction') {
    // Handle user action tracking
    (async () => {
      try {
        const trackingData = msg.trackingData;
        const existing = await chrome.storage.local.get('spicyJollofTracking');
        const trackingArray = existing.spicyJollofTracking || [];
        
        trackingArray.push(trackingData);
        
        // Keep only last 1000 tracking entries
        if (trackingArray.length > 1000) {
          trackingArray.splice(0, trackingArray.length - 1000);
        }
        
        await chrome.storage.local.set({ spicyJollofTracking: trackingArray });
        
        // Update stats based on action
        if (trackingData.action === 'download') {
          const stats = await chrome.storage.sync.get('stats');
          const currentStats = stats.stats || { images: 0, videos: 0, total: 0, successRate: 100 };
          
          if (trackingData.data.type === 'image') {
            currentStats.images++;
          } else if (trackingData.data.type === 'video') {
            currentStats.videos++;
          }
          currentStats.total++;
          
          await chrome.storage.sync.set({ stats: currentStats });
          
          // Show download count on badge with glow effect
          chrome.action.setBadgeText({ text: String(currentStats.total) });
          chrome.action.setBadgeBackgroundColor({ color: '#FF6B9D' });
          
          // Clear badge after 3 seconds
          setTimeout(() => {
            chrome.action.setBadgeText({ text: '' });
          }, 3000);
        }
        
        console.log('[SW] Tracked action:', trackingData.action);
      } catch (error) {
        console.error('[SW] Failed to track action:', error);
      }
    })();
  }
  if (action === 'downloadCompleted') {
    console.log('[SW] downloadCompleted:', data);
    chrome.action.setBadgeText({ text: '✔' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1200);
  }
  if (action === 'downloadError') {
    console.warn('[SW] downloadError:', data);
    chrome.action.setBadgeText({ text: '!' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1500);
  }
  // keep the channel open only if we plan to async sendResponse
  // here we don't, so return false
  return false;
});

// -- download lifecycle logging (optional but useful)
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current === 'complete') {
    console.log('[SW] chrome.downloads completed:', delta.id);
    chrome.action.setBadgeText({ text: '✔' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1200);
  }
});
