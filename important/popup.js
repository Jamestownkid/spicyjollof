// --- harden storage calls so errors never escape (popup.js) ---
const SafeStorage = (() => {
  const sync = chrome?.storage?.sync;
  const local = chrome?.storage?.local;
  const shim = {
    get: async () => ({}),
    set: async () => {},
    clear: async () => {},
  };
  // prefer sync, fall back to local, else no-op shim
  return sync ?? local ?? shim;
})();

// convenience wrappers (always resolve, never throw)
async function ssGet(keys) {
  try { return await SafeStorage.get(keys); } catch { return {}; }
}
async function ssSet(obj) {
  try { await SafeStorage.set(obj); } catch {}
}
async function ssClear() {
  try { await SafeStorage.clear(); } catch {}
}

// --- swallow uncaught errors after logging ---
window.addEventListener('error', (e) => {
  try { window.spicyJollofLogger?.logError('window.error', e.error || new Error(e.message)); } catch {}
  e.preventDefault();
  return true; // tell the browser we handled it
});

window.addEventListener('unhandledrejection', (e) => {
  try {
    const err = e.reason instanceof Error ? e.reason : new Error(String(e.reason));
    window.spicyJollofLogger?.logError('unhandledrejection', err);
  } catch {}
  e.preventDefault();
  return true;
});

// Initialize logger for popup
if (typeof SpicyLogger !== 'undefined') {
  window.spicyJollofLogger = new SpicyLogger();
}

// a. popup ui controller for spicy jollof - SINGLE CLASS ONLY
class PopupController {
  constructor() {
    this.isFlipped = false;
    this.downloadMode = true;
    this.currentPanel = 'front';
    this.spinCount = 0; // Track spin count for alternating directions
    this.stats = {
      images: 0,
      videos: 0, 
      total: 0,
      successRate: 100
    };
    
    this.followerStats = {
      followers: 0,
      following: 0
    };
    
    this.init();
  }

  async init() {
    await this.loadStorageData();
    this.setupEventListeners();
    this.updateUI();
    await this.updateTabCount();
    this.startPeriodicUpdates();
  }

  async loadStorageData() {
    try {
      // Use safe storage wrapper
      const data = await ssGet({
        downloadMode: true,
        theme: 'voidstorm',
        customColors: {
          primary: '#6a5acd',
          accent: '#483d8b'
        },
        buttonsColor: '#9C27B0',
        instagramColor: '#E4405F',
        stats: {
          images: 0,
          videos: 0,
          total: 0,
          successRate: 100
        },
        followerStats: {
          followers: 0,
          following: 0
        },
        buttonColorScheme: 'purple'
      });

      this.downloadMode = data.downloadMode;
      this.stats = data.stats;
      this.followerStats = data.followerStats || { followers: 0, following: 0 };

      // Set UI elements safely
      const themeDropdown = document.getElementById('theme-dropdown');
      const primaryColor = document.getElementById('primary-color');
      const accentColor = document.getElementById('accent-color');
      const buttonsColor = document.getElementById('buttons-color');
      const instagramColor = document.getElementById('instagram-color');
      const followersInput = document.getElementById('followers-input');
      const followingInput = document.getElementById('following-input');
      const buttonColorDropdown = document.getElementById('button-color-dropdown');
      
      if (themeDropdown) themeDropdown.value = data.theme;
      if (primaryColor) primaryColor.value = data.customColors.primary;
      if (accentColor) accentColor.value = data.customColors.accent;
      if (buttonsColor) buttonsColor.value = data.buttonsColor;
      if (instagramColor) instagramColor.value = data.instagramColor;
      if (followersInput) followersInput.value = this.followerStats.followers;
      if (followingInput) followingInput.value = this.followerStats.following;
      if (buttonColorDropdown) buttonColorDropdown.value = data.buttonColorScheme;

      // Apply theme and colors
      if (data.theme === 'custom') {
        // For custom theme, apply custom colors and remove preset themes
        document.body.classList.remove('theme-voidstorm', 'theme-cyberpulse', 'theme-neondream', 'theme-shadowfire');
        document.body.classList.add('theme-custom');
        this.updateCustomColors(data.customColors);
      } else {
        this.applyTheme(data.theme);
        this.updateCustomColors(data.customColors);
      }

      // Apply separated colors
      this.updateFrontButtonColorsFromValue(data.buttonsColor);
      this.updateInstagramColorFromValue(data.instagramColor);

      // Apply button color scheme
      const container = document.querySelector('.popup-container');
      if (container) {
        container.classList.remove('button-scheme-green', 'button-scheme-blue', 'button-scheme-purple', 'button-scheme-orange', 'button-scheme-red', 'button-scheme-teal');
        container.classList.add(`button-scheme-${data.buttonColorScheme}`);
      }

      console.log('Storage data loaded successfully:', data);

    } catch (error) {
      console.error('failed to load storage data:', error);
      this.logError('storage load failed', error);
    }
  }

  // b. event listeners setup - FIXED NULL CHECKS
  setupEventListeners() {
    const powerToggle = document.getElementById('power-toggle');
    if (powerToggle) {
      powerToggle.addEventListener('click', () => {
        this.toggleDownloadMode();
      });
    }

    const spinnerFront = document.getElementById('spinner-front');
    if (spinnerFront) {
      spinnerFront.addEventListener('click', () => {
        this.flipToBack();
      });
    }

    const spinnerBack = document.getElementById('spinner-back');
    if (spinnerBack) {
      spinnerBack.addEventListener('click', () => {
        this.flipToFront();
      });
      // Double-click to access button panel
      spinnerBack.addEventListener('dblclick', () => {
        this.flipToButtonPanel();
      });
    }

    const refreshBtn = document.getElementById('refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        this.refreshExtension();
      });
    }

    const logsBtn = document.getElementById('logs-btn');
    if (logsBtn) {
      logsBtn.addEventListener('click', () => {
        this.copyLogsToClipboard();
      });
    }

    const siteBtn = document.getElementById('site-btn');
    if (siteBtn) {
      siteBtn.addEventListener('click', () => {
        try {
          chrome.tabs.create({ url: 'https://sparklylabz.com' });
          // Remove glow effect after clicking sparkly labs
          this.removeGlowEffect();
          // Remove sparkly button glow
          siteBtn.classList.add('glow-removed');
        } catch (error) {
          console.error('failed to create tab:', error);
        }
      });
    }

    const themeDropdown = document.getElementById('theme-dropdown');
    if (themeDropdown) {
      themeDropdown.addEventListener('change', async (e) => {
        const themeName = e.target.value;
        this.applyTheme(themeName);
        
        // Update Primary/Secondary sliders to reflect theme colors
        this.updateColorPickersFromTheme(themeName);
        
        // Don't auto-save - let user click Save button
        console.log('Theme changed to:', themeName);
      });
    }

    // Primary color picker - auto-apply to Instagram
    const primaryColorPicker = document.getElementById('primary-color');
    if (primaryColorPicker) {
      primaryColorPicker.addEventListener('change', () => {
        this.updateCustomColorsPreview();
        // Auto-apply to Instagram immediately
        this.autoApplyToInstagram();
      });
      primaryColorPicker.addEventListener('input', () => {
        this.updateCustomColorsPreview();
        // Auto-apply to Instagram in real-time
        this.autoApplyToInstagram();
      });
    }

    // Secondary color picker - just for extension preview
    const accentColorPicker = document.getElementById('accent-color');
    if (accentColorPicker) {
      accentColorPicker.addEventListener('change', () => {
        this.updateCustomColorsPreview();
      });
      accentColorPicker.addEventListener('input', () => {
        this.updateCustomColorsPreview();
      });
    }

    // Buttons color picker (for front buttons only)
    const buttonsColorPicker = document.getElementById('buttons-color');
    if (buttonsColorPicker) {
      buttonsColorPicker.addEventListener('change', () => {
        this.updateFrontButtonColors();
      });
      buttonsColorPicker.addEventListener('input', () => {
        this.updateFrontButtonColors();
      });
    }

    // Instagram color picker (for Instagram CSS only)
    const instagramColorPicker = document.getElementById('instagram-color');
    if (instagramColorPicker) {
      instagramColorPicker.addEventListener('change', () => {
        this.updateInstagramColorPreview();
      });
      instagramColorPicker.addEventListener('input', () => {
        this.updateInstagramColorPreview();
      });
    }

    // Save settings button
    const saveSettingsBtn = document.getElementById('save-settings-btn');
    if (saveSettingsBtn) {
      saveSettingsBtn.addEventListener('click', () => {
        this.saveAllSettings();
      });
    }

    // NEW: Apply to Extension button (back panel)
    const applyExtensionBtn = document.getElementById('apply-extension-btn');
    if (applyExtensionBtn) {
      applyExtensionBtn.addEventListener('click', () => {
        this.applyColorsToExtension();
      });
    }

    // NEW: Apply to Instagram button (back panel)  
    const applyInstagramBtnBack = document.getElementById('apply-instagram-btn-back');
    if (applyInstagramBtnBack) {
      applyInstagramBtnBack.addEventListener('click', () => {
        this.applyColorsToInstagram();
        // Remove glow effect after clicking Instagram button
        this.removeGlowEffect();
      });
    }
    
    // New button event listeners
    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this.resetSettings();
      });
    }
    
    const applyInstagramBtn = document.getElementById('apply-instagram-btn');
    if (applyInstagramBtn) {
      applyInstagramBtn.addEventListener('click', () => {
        this.applyColorsToInstagram();
        // Remove glow effect after clicking Instagram button
        this.removeGlowEffect();
      });
    }
    
    const saveStatsBtn = document.getElementById('save-stats-btn');
    if (saveStatsBtn) {
      saveStatsBtn.addEventListener('click', () => {
        this.saveFollowerStats();
      });
    }
    
    const clearStatsBtn = document.getElementById('clear-stats-btn');
    if (clearStatsBtn) {
      clearStatsBtn.addEventListener('click', () => {
        this.clearStats();
      });
    }
    
    const clearLogsBtn = document.getElementById('clear-logs-btn');
    if (clearLogsBtn) {
      clearLogsBtn.addEventListener('click', () => {
        this.clearLogs();
      });
    }
    
    const resetAllBtn = document.getElementById('reset-all-btn');
    if (resetAllBtn) {
      resetAllBtn.addEventListener('click', () => {
        this.resetAll();
      });
    }

    // Button color dropdown
    const buttonColorDropdown = document.getElementById('button-color-dropdown');
    if (buttonColorDropdown) {
      buttonColorDropdown.addEventListener('change', (e) => {
        this.updateButtonColorPreview(e.target.value);
      });
    }

    // Apply button colors
    const applyButtonColorsBtn = document.getElementById('apply-button-colors');
    if (applyButtonColorsBtn) {
      applyButtonColorsBtn.addEventListener('click', () => {
        this.applyButtonColors();
      });
    }

    // Button panel spinner
    const spinnerButton = document.getElementById('spinner-button');
    if (spinnerButton) {
      spinnerButton.addEventListener('click', () => {
        this.flipToFront();
      });
    }
  }

  // c. panel flipping functions with 3-panel navigation
  flipToBack() {
    const spinnerBtn = document.getElementById('spinner-front');
    const container = document.querySelector('.popup-container');
    const imageOverlay = document.getElementById('spinning-image-overlay');
    const spinningImage = imageOverlay?.querySelector('.spinning-image');

    this.spinCount++;
    const isClockwise = this.spinCount % 2 === 1;
    const imageSrc = isClockwise ? '../icons/image.png' : '../icons/image2.png';

    if (spinnerBtn) {
      spinnerBtn.classList.add(isClockwise ? 'spinning-clockwise' : 'spinning-counter');
    }

    // Set the correct image and animation direction
    if (spinningImage) {
      spinningImage.src = imageSrc;
      if (!isClockwise) {
        spinningImage.classList.add('reverse');
      } else {
        spinningImage.classList.remove('reverse');
      }
    }

    // Show spinning image after 250ms for 500ms duration
    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.add('show');
      }
    }, 250);

    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.remove('show');
      }
    }, 750);

    setTimeout(() => {
      if (container) {
        container.classList.add('flipped');
        // Show back panel, hide button panel
        document.getElementById('back-panel').style.display = 'flex';
        document.getElementById('button-panel').style.display = 'none';
      }
      this.isFlipped = true;
      this.currentPanel = 'back';
      if (spinnerBtn) {
        spinnerBtn.classList.remove('spinning-clockwise', 'spinning-counter');
      }
    }, 1000);
  }

  flipToFront() {
    const spinnerBtn = document.getElementById('spinner-back') || document.getElementById('spinner-button');
    const container = document.querySelector('.popup-container');
    const imageOverlay = document.getElementById('spinning-image-overlay');
    const spinningImage = imageOverlay?.querySelector('.spinning-image');

    this.spinCount++;
    const isClockwise = this.spinCount % 2 === 1;
    const imageSrc = isClockwise ? '../icons/image.png' : '../icons/image2.png';

    if (spinnerBtn) {
      spinnerBtn.classList.add(isClockwise ? 'spinning-clockwise' : 'spinning-counter');
    }

    // Set the correct image and animation direction
    if (spinningImage) {
      spinningImage.src = imageSrc;
      if (!isClockwise) {
        spinningImage.classList.add('reverse');
      } else {
        spinningImage.classList.remove('reverse');
      }
    }

    // Show spinning image after 250ms for 500ms duration
    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.add('show');
      }
    }, 250);

    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.remove('show');
      }
    }, 750);

    setTimeout(() => {
      if (container) {
        container.classList.remove('flipped');
        // Show front panel, hide others
        document.getElementById('back-panel').style.display = 'none';
        document.getElementById('button-panel').style.display = 'none';
      }
      this.isFlipped = false;
      this.currentPanel = 'front';
      if (spinnerBtn) {
        spinnerBtn.classList.remove('spinning-clockwise', 'spinning-counter');
      }
    }, 1000);
  }

  flipToButtonPanel() {
    const spinnerBtn = document.getElementById('spinner-back');
    const container = document.querySelector('.popup-container');
    const imageOverlay = document.getElementById('spinning-image-overlay');
    const spinningImage = imageOverlay?.querySelector('.spinning-image');

    this.spinCount++;
    const isClockwise = this.spinCount % 2 === 1;
    const imageSrc = isClockwise ? '../icons/image.png' : '../icons/image2.png';

    if (spinnerBtn) {
      spinnerBtn.classList.add(isClockwise ? 'spinning-clockwise' : 'spinning-counter');
    }

    // Set the correct image and animation direction
    if (spinningImage) {
      spinningImage.src = imageSrc;
      if (!isClockwise) {
        spinningImage.classList.add('reverse');
      } else {
        spinningImage.classList.remove('reverse');
      }
    }

    // Show spinning image after 250ms for 500ms duration
    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.add('show');
      }
    }, 250);

    setTimeout(() => {
      if (imageOverlay) {
        imageOverlay.classList.remove('show');
      }
    }, 750);

    setTimeout(() => {
      if (container) {
        container.classList.add('flipped');
        // Show button panel, hide back panel
        document.getElementById('back-panel').style.display = 'none';
        document.getElementById('button-panel').style.display = 'flex';
      }
      this.isFlipped = true;
      this.currentPanel = 'button';
      if (spinnerBtn) {
        spinnerBtn.classList.remove('spinning-clockwise', 'spinning-counter');
      }
    }, 1000);
  }

  // d. toggle download mode with animation - UPDATED FOR NEW LAYOUT
  toggleDownloadMode() {
    this.downloadMode = !this.downloadMode;

    const toggle = document.getElementById('power-toggle');
    const toggleText = document.querySelector('.toggle-text');
    const statusText = document.getElementById('status-text');

    if (toggle) {
      toggle.style.animation = 'spin 1s ease-in-out';
      toggle.setAttribute('aria-pressed', String(this.downloadMode));
    }

    setTimeout(() => {
      if (this.downloadMode) {
        if (toggle) {
          toggle.classList.add('active');
          toggle.classList.remove('inactive');
        }
        if (toggleText) {
          toggleText.textContent = 'READY TO RUMBLE: ON';
        }
        if (statusText) {
          statusText.textContent = 'ON';
        }
      } else {
        if (toggle) {
          toggle.classList.add('inactive');
          toggle.classList.remove('active');
        }
        if (toggleText) {
          toggleText.textContent = 'READY TO RUMBLE: OFF';
        }
        if (statusText) {
          statusText.textContent = 'OFF';
        }
      }

      if (toggle) {
        toggle.style.animation = '';
      }
      this.saveSettings();
      this.updateExtensionState();
    }, 500);
  }

  // e. update tab count and glow state
  async updateTabCount() {
    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      const tabCountElement = document.getElementById('tab-count');
      if (tabCountElement) {
        tabCountElement.textContent = tabs.length;
      }

      const container = document.querySelector('.popup-container');
      if (container) {
        if (tabs.length > 0 && this.downloadMode) {
          container.classList.add('active');
        } else {
          container.classList.remove('active');
        }
      }
    } catch (error) {
      console.error('failed to update tab count:', error);
    }
  }

  // Remove glow effect until next refresh
  removeGlowEffect() {
    const container = document.querySelector('.popup-container');
    if (container) {
      container.classList.remove('active');
      console.log('Glow effect removed until next refresh');
    }
  }

  // Auto-apply primary color to Instagram (silent, no button feedback)
  async autoApplyToInstagram() {
    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      if (tabs.length === 0) return;

      const primaryColorPicker = document.getElementById('primary-color');
      const colors = {
        primary: primaryColorPicker ? primaryColorPicker.value : '#FF6B9D'
      };

      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, { 
            action: 'applyColorsToInstagram', 
            colors: colors 
          });
        } catch (error) {
          // Silently ignore errors for auto-apply
        }
      }

      // Save to storage for persistence
      ssSet({ instagramColors: colors });
    } catch (error) {
      // Silently ignore errors for auto-apply
    }
  }

  // Update button color preview
  updateButtonColorPreview(scheme) {
    const buttonPanel = document.getElementById('button-panel');
    if (buttonPanel) {
      // Remove existing scheme classes
      buttonPanel.classList.remove('button-scheme-green', 'button-scheme-blue', 'button-scheme-purple', 'button-scheme-orange', 'button-scheme-red', 'button-scheme-teal');
      // Add new scheme class
      buttonPanel.classList.add(`button-scheme-${scheme}`);
    }
  }

  // Apply button colors to entire extension
  async applyButtonColors() {
    const dropdown = document.getElementById('button-color-dropdown');
    const applyBtn = document.getElementById('apply-button-colors');
    const originalText = applyBtn ? applyBtn.textContent : '';
    
    if (!dropdown) return;
    
    const scheme = dropdown.value;
    
    try {
      if (applyBtn) {
        applyBtn.textContent = 'Applying...';
        applyBtn.disabled = true;
      }

      // Apply to entire popup container
      const container = document.querySelector('.popup-container');
      if (container) {
        // Remove existing scheme classes
        container.classList.remove('button-scheme-green', 'button-scheme-blue', 'button-scheme-purple', 'button-scheme-orange', 'button-scheme-red', 'button-scheme-teal');
        // Add new scheme class
        container.classList.add(`button-scheme-${scheme}`);
      }

      // Save to storage
      await ssSet({ buttonColorScheme: scheme });

      if (applyBtn) {
        applyBtn.textContent = 'Applied!';
        setTimeout(() => {
          applyBtn.textContent = originalText;
          applyBtn.disabled = false;
        }, 1500);
      }

      console.log('Button color scheme applied:', scheme);
      this.logAction('button colors applied', scheme);

    } catch (error) {
      console.error('Failed to apply button colors:', error);
      if (applyBtn) {
        applyBtn.textContent = 'Failed!';
        setTimeout(() => {
          applyBtn.textContent = originalText;
          applyBtn.disabled = false;
        }, 1500);
      }
    }
  }

  // f. refresh extension function
  async refreshExtension() {
    const refreshBtn = document.getElementById('refresh-btn');
    const originalText = refreshBtn ? refreshBtn.innerHTML : '';

    if (refreshBtn) {
      refreshBtn.textContent = 'Refreshing...';
      refreshBtn.disabled = true;
    }

    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      for (const tab of tabs) {
        await chrome.tabs.reload(tab.id);
      }

      await this.updateTabCount();
      this.logAction('extension refreshed', `refreshed ${tabs.length} instagram tabs`);

    } catch (error) {
      console.error('failed to refresh:', error);
      this.logError('refresh failed', error);
    } finally {
      setTimeout(() => {
        if (refreshBtn) {
          refreshBtn.textContent = 'Refresh';
          refreshBtn.disabled = false;
        }
      }, 1000);
    }
  }

  // g. copy logs to clipboard - IMPROVED FALLBACK UX
  async copyLogsToClipboard() {
    const logsBtn = document.getElementById('logs-btn');
    const originalText = logsBtn ? logsBtn.innerHTML : '';

    try {
      const logs = await chrome.storage.local.get('spicyJollofLogs');
      const logData = logs.spicyJollofLogs || [];

      const enhancedLogs = await this.getEnhancedLogs();
      const jsonText = JSON.stringify(enhancedLogs, null, 2);

      // try clipboard API first
      try {
        await navigator.clipboard.writeText(jsonText);
        
        if (logsBtn) {
          logsBtn.textContent = 'Copied!';
        }

        setTimeout(() => {
          if (logsBtn) {
            logsBtn.innerHTML = originalText;
          }
        }, 1500);
      } catch (clipboardError) {
        // fallback: create textarea for manual copy
        this.showManualCopyFallback(jsonText, logsBtn, originalText);
      }
      
      this.logAction('logs exported', `JSON format with ${enhancedLogs.summary?.totalActions || 0} tracked actions`);

    } catch (error) {
      console.error('failed to copy logs:', error);
      if (logsBtn) {
        logsBtn.innerHTML = '<span>âŒ</span> failed';
        setTimeout(() => {
          logsBtn.innerHTML = originalText;
        }, 1500);
      }
    }
  }

  showManualCopyFallback(logText, button, originalText) {
    // create hidden textarea with logs
    const textarea = document.createElement('textarea');
    textarea.value = logText;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    
    // select the text
    textarea.select();
    textarea.setSelectionRange(0, 99999);
    
    if (button) {
      button.innerHTML = '<span>ðŸ“‹</span> Select All + Ctrl+C';
      setTimeout(() => {
        button.innerHTML = originalText;
        document.body.removeChild(textarea);
      }, 3000);
    }
  }

  // h. apply theme function
  applyTheme(themeName) {
    document.body.classList.remove('theme-voidstorm', 'theme-cyberpulse', 'theme-neondream', 'theme-shadowfire');
    document.body.classList.add(`theme-${themeName}`);
    this.loadThemeCSS(themeName);
    // Also push preset theme to Instagram tabs via content script
    this.applyPresetToInstagram(themeName).catch(() => {});
  }

  loadThemeCSS(themeName) {
    const existingLink = document.getElementById('theme-css');
    if (existingLink) {
      existingLink.remove();
    }

    const link = document.createElement('link');
    link.id = 'theme-css';
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(`themes/${themeName}.css`);
    document.head.appendChild(link);
  }

  async applyPresetToInstagram(themeName) {
    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, { action: 'applyPresetThemeToPage', theme: themeName });
        } catch (error) {
          try {
            await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['important/instagram.js'] });
            await chrome.tabs.sendMessage(tab.id, { action: 'applyPresetThemeToPage', theme: themeName });
          } catch (e2) {
            console.log('Failed to apply preset to tab:', tab.id, e2.message);
          }
        }
      }
    } catch (e) {
      console.log('applyPresetToInstagram error:', e.message);
    }
  }

  // i. color customization functions - FIXED TO WORK PROPERLY
  updateCustomColorsPreview() {
    const primaryColor = document.getElementById('primary-color');
    const accentColor = document.getElementById('accent-color');

    if (primaryColor && accentColor) {
      const primary = primaryColor.value;
      const accent = accentColor.value;
      const glow = primary; // Use primary as glow color

      // Apply colors immediately to preview
      document.documentElement.style.setProperty('--primary-color', primary);
      document.documentElement.style.setProperty('--accent-color', accent);
      document.documentElement.style.setProperty('--glow-color', glow);
      
      // Remove theme classes to show custom colors
      document.body.classList.remove('theme-voidstorm', 'theme-cyberpulse', 'theme-neondream', 'theme-shadowfire');
      
      console.log('Custom colors updated:', { primary, accent, glow });
    }
  }

  updateCustomColors(colors) {
    document.documentElement.style.setProperty('--primary-color', colors.primary);
    document.documentElement.style.setProperty('--accent-color', colors.accent);
    document.documentElement.style.setProperty('--glow-color', colors.primary); // Use primary as glow
  }

  // Update front button colors only
  updateFrontButtonColors() {
    const buttonsColorPicker = document.getElementById('buttons-color');
    if (buttonsColorPicker) {
      const buttonColor = buttonsColorPicker.value;
      const buttonBorder = this.darkenColor(buttonColor, 20);
      const buttonHover = this.darkenColor(buttonColor, 30);
      const buttonGlow = this.hexToRgba(buttonColor, 0.4);
      
      // Apply front button colors immediately
      document.documentElement.style.setProperty('--front-button-color', buttonColor);
      document.documentElement.style.setProperty('--front-button-border', buttonBorder);
      document.documentElement.style.setProperty('--front-button-hover', buttonHover);
      document.documentElement.style.setProperty('--front-button-glow', buttonGlow);
      
      console.log('Front button colors updated:', { buttonColor, buttonBorder, buttonHover, buttonGlow });
    }
  }

  // Update Instagram color preview only
  updateInstagramColorPreview() {
    const instagramColorPicker = document.getElementById('instagram-color');
    if (instagramColorPicker) {
      const instagramColor = instagramColorPicker.value;
      document.documentElement.style.setProperty('--instagram-color', instagramColor);
      console.log('Instagram color updated:', instagramColor);
    }
  }

  // Update color pickers to reflect theme colors
  updateColorPickersFromTheme(themeName) {
    const primaryColorPicker = document.getElementById('primary-color');
    const accentColorPicker = document.getElementById('accent-color');
    
    const themeColors = {
      voidstorm: { primary: '#6a5acd', accent: '#483d8b' },
      cyberpulse: { primary: '#00bfff', accent: '#1e90ff' },
      neondream: { primary: '#ff1493', accent: '#da70d6' },
      shadowfire: { primary: '#ff4500', accent: '#ff6347' }
    };
    
    if (themeColors[themeName]) {
      if (primaryColorPicker) primaryColorPicker.value = themeColors[themeName].primary;
      if (accentColorPicker) accentColorPicker.value = themeColors[themeName].accent;
      
      // Update the extension colors immediately
      this.updateCustomColors({
        primary: themeColors[themeName].primary,
        accent: themeColors[themeName].accent
      });
    }
  }

  // Helper function to darken a color
  darkenColor(color, percent) {
    const num = parseInt(color.replace("#", ""), 16);
    const amt = Math.round(2.55 * percent);
    const R = (num >> 16) - amt;
    const G = (num >> 8 & 0x00FF) - amt;
    const B = (num & 0x0000FF) - amt;
    return "#" + (0x1000000 + (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 +
      (G < 255 ? G < 1 ? 0 : G : 255) * 0x100 +
      (B < 255 ? B < 1 ? 0 : B : 255)).toString(16).slice(1);
  }

  updateFrontButtonColorsFromValue(buttonColor) {
    if (buttonColor) {
      const buttonBorder = this.darkenColor(buttonColor, 20);
      const buttonHover = this.darkenColor(buttonColor, 30);
      const buttonGlow = this.hexToRgba(buttonColor, 0.4);
      
      // Apply front button colors immediately
      document.documentElement.style.setProperty('--front-button-color', buttonColor);
      document.documentElement.style.setProperty('--front-button-border', buttonBorder);
      document.documentElement.style.setProperty('--front-button-hover', buttonHover);
      document.documentElement.style.setProperty('--front-button-glow', buttonGlow);
    }
  }

  updateInstagramColorFromValue(instagramColor) {
    if (instagramColor) {
      document.documentElement.style.setProperty('--instagram-color', instagramColor);
    }
  }

  // Force update button colors by triggering a repaint
  forceButtonColorUpdate() {
    const buttons = document.querySelectorAll('.action-btn, .status-display');
    buttons.forEach(button => {
      button.style.opacity = '0.99';
      setTimeout(() => {
        button.style.opacity = '';
      }, 10);
    });
  }

  // Helper function to convert hex to rgba
  hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // Clear Instagram colors (remove all custom styling)
  async clearInstagramColors() {
    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      
      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, { action: 'clearTheme' });
        } catch (error) {
          console.log('Could not clear theme from tab:', tab.id);
        }
      }
      
      // Clear from storage
      try { await chrome.storage.sync.remove('instagramColors'); } catch {}
      try { await chrome.storage.local.remove('instagramColors'); } catch {}
      
      console.log('Instagram colors cleared from', tabs.length, 'tabs');
    } catch (error) {
      console.error('Failed to clear Instagram colors:', error);
    }
  }

  async applyColorsToExtension() {
    const applyBtn = document.getElementById('apply-extension-btn');
    const originalText = applyBtn ? applyBtn.textContent : '';

    const primaryColor = document.getElementById('primary-color');
    const accentColor = document.getElementById('accent-color');

    const customColors = {
      primary: primaryColor ? primaryColor.value : '#4a90e2',
      accent: accentColor ? accentColor.value : '#7b68ee'
    };

    try {
      // Save to storage and update current theme
      await ssSet({ 
        customColors: customColors,
        theme: 'custom' // Set theme to custom so it loads these colors
      });
      await chrome.storage.local.set({ 
        customColors: customColors,
        theme: 'custom'
      });
      
      // Update the CSS variables immediately
      this.updateCustomColors(customColors);
      
      // Remove any theme classes and apply custom
      document.body.classList.remove('theme-voidstorm', 'theme-cyberpulse', 'theme-neondream', 'theme-shadowfire');
      document.body.classList.add('theme-custom');

      if (applyBtn) {
        applyBtn.textContent = 'Applied!';
        applyBtn.style.background = 'linear-gradient(45deg, #4caf50, #45a049)';
      }

      setTimeout(() => {
        if (applyBtn) {
          applyBtn.textContent = originalText;
          applyBtn.style.background = '';
        }
      }, 2000);

      console.log('Extension colors applied successfully:', customColors);
      this.logAction('extension colors applied', JSON.stringify(customColors));

    } catch (error) {
      console.error('failed to apply extension colors:', error);
      if (applyBtn) {
        applyBtn.textContent = 'Failed!';
        setTimeout(() => {
          applyBtn.textContent = originalText;
        }, 1500);
      }
    }
  }


  // Save all settings to storage
  async saveAllSettings() {
    const saveBtn = document.getElementById('save-settings-btn');
    const originalText = saveBtn ? saveBtn.textContent : '';
    
    if (saveBtn) {
      saveBtn.textContent = 'Saving...';
      saveBtn.disabled = true;
    }

    try {
      const primaryColorPicker = document.getElementById('primary-color');
      const accentColorPicker = document.getElementById('accent-color');
      const buttonsColorPicker = document.getElementById('buttons-color');
      const instagramColorPicker = document.getElementById('instagram-color');
      const themeDropdown = document.getElementById('theme-dropdown');

      const settings = {
        downloadMode: this.downloadMode,
        theme: themeDropdown?.value || 'voidstorm',
        customColors: {
          primary: primaryColorPicker?.value || '#FF6B9D',
          accent: accentColorPicker?.value || '#4DA3E0'
        },
        buttonsColor: buttonsColorPicker?.value || '#9C27B0',
        instagramColor: instagramColorPicker?.value || '#E4405F'
      };

      await ssSet(settings);
      try { await chrome.storage.local.set(settings); } catch {}

      if (saveBtn) {
        saveBtn.textContent = 'Saved!';
        setTimeout(() => {
          saveBtn.textContent = originalText;
          saveBtn.disabled = false;
        }, 1500);
      }

      console.log('All settings saved:', settings);
      this.logAction('settings saved', JSON.stringify(settings));

    } catch (error) {
      console.error('Failed to save settings:', error);
      if (saveBtn) {
        saveBtn.textContent = 'Failed!';
        setTimeout(() => {
          saveBtn.textContent = originalText;
          saveBtn.disabled = false;
        }, 1500);
      }
    }
  }

  // j. save settings to storage - SIMPLIFIED
  async saveSettings() {
    // This is kept for compatibility but now just calls saveAllSettings
    await this.saveAllSettings();
  }

  // k. update ui elements - UPDATED FOR NEW LAYOUT WITH DISABLE STATE
  updateUI() {
    const toggle = document.getElementById('power-toggle');
    const toggleText = document.querySelector('.toggle-text');
    const statusText = document.getElementById('status-text');
    const container = document.querySelector('.popup-container');

    if (this.downloadMode) {
      if (toggle) {
        toggle.classList.add('active');
        toggle.classList.remove('inactive');
        toggle.setAttribute('aria-pressed', 'true');
      }
      if (toggleText) toggleText.textContent = 'READY TO RUMBLE: ON';
      if (statusText) statusText.textContent = 'ON';
      if (container) container.classList.remove('extension-disabled');
    } else {
      if (toggle) {
        toggle.classList.add('inactive');
        toggle.classList.remove('active');
        toggle.setAttribute('aria-pressed', 'false');
      }
      if (toggleText) toggleText.textContent = 'READY TO RUMBLE: OFF';
      if (statusText) statusText.textContent = 'OFF';
      if (container) container.classList.add('extension-disabled');
    }
  }

  // l. broadcast extension state to content scripts - IMPROVED ERROR LOGGING
  async updateExtensionState() {
    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, {
            action: 'updateDownloadMode',
            enabled: this.downloadMode
          });
          
          // If turning off, also clear Instagram styling
          if (!this.downloadMode) {
            await chrome.tabs.sendMessage(tab.id, { action: 'clearTheme' });
          }
        } catch (error) {
          console.log('could not send message to tab:', tab.id, chrome.runtime.lastError?.message || error.message);
        }
      }

      // notify service worker to update badge
      try {
        await chrome.runtime.sendMessage({
          action: 'updateBadge',
          downloadMode: this.downloadMode
        });
      } catch (error) {
        console.log('could not notify service worker:', chrome.runtime.lastError?.message || error.message);
      }

      // If turning off, clear Instagram colors from storage
      if (!this.downloadMode) {
        try { await chrome.storage.sync.remove('instagramColors'); } catch {}
        try { await chrome.storage.local.remove('instagramColors'); } catch {}
      }

      this.logAction('extension state updated', `download mode: ${this.downloadMode ? 'ON' : 'OFF'}`);

    } catch (error) {
      console.error('failed to update extension state:', error);
    }
  }

  // m. periodic updates - INCREASED INTERVAL TO REDUCE CYCLES
  startPeriodicUpdates() {
    setInterval(() => {
      this.updateTabCount();
    }, 10000); // changed from 5s to 10s
  }

  // n. logging functions
  async logAction(action, details = '') {
    const logEntry = {
      timestamp: new Date().toISOString(),
      type: 'action',
      action,
      details
    };

    try {
      const logs = await chrome.storage.local.get('spicyJollofLogs');
      const logArray = logs.spicyJollofLogs || [];
      logArray.push(logEntry);

      if (logArray.length > 2000) {
        logArray.splice(0, logArray.length - 2000);
      }

      await chrome.storage.local.set({ spicyJollofLogs: logArray });
    } catch (error) {
      console.error('failed to log action:', error);
    }
  }

  async logError(action, error) {
    const logEntry = {
      timestamp: new Date().toISOString(),
      type: 'error',
      action,
      details: error.toString()
    };

    try {
      const logs = await chrome.storage.local.get('spicyJollofLogs');
      const logArray = logs.spicyJollofLogs || [];
      logArray.push(logEntry);

      if (logArray.length > 2000) {
        logArray.splice(0, logArray.length - 2000);
      }

      await chrome.storage.local.set({ spicyJollofLogs: logArray });
    } catch (error) {
      console.error('failed to log error:', error);
    }
  }
  
  // p. new functionality methods
  async saveFollowerStats() {
    const followersInput = document.getElementById('followers-input');
    const followingInput = document.getElementById('following-input');
    const saveBtn = document.getElementById('save-stats-btn');
    
    if (followersInput && followingInput && saveBtn) {
      const followers = parseInt(followersInput.value) || 0;
      const following = parseInt(followingInput.value) || 0;
      
      this.followerStats = { followers, following };
      
      try {
        await ssSet({ followerStats: this.followerStats });
        
        const originalText = saveBtn.textContent;
        saveBtn.textContent = 'Saved!';
        saveBtn.style.background = 'linear-gradient(45deg, #4caf50, #45a049)';
        
        setTimeout(() => {
          saveBtn.textContent = originalText;
          saveBtn.style.background = '';
        }, 1500);
        
        this.logAction('follower stats saved', `followers: ${followers}, following: ${following}`);
      } catch (error) {
        console.error('failed to save follower stats:', error);
        saveBtn.textContent = 'Failed!';
        setTimeout(() => {
          saveBtn.textContent = 'Save';
        }, 1500);
      }
    }
  }
  
  async resetSettings() {
    const resetBtn = document.getElementById('reset-btn');
    const originalText = resetBtn ? resetBtn.textContent : '';
    
    if (resetBtn) {
      resetBtn.textContent = 'Resetting...';
      resetBtn.disabled = true;
    }
    
    try {
      // Reset to default theme
      const themeDropdown = document.getElementById('theme-dropdown');
      if (themeDropdown) {
        themeDropdown.value = 'voidstorm';
        this.applyTheme('voidstorm');
      }
      
      // Reset custom colors
      const primaryColor = document.getElementById('primary-color');
      const accentColor = document.getElementById('accent-color');
      const buttonsColor = document.getElementById('buttons-color');
      
      if (primaryColor) primaryColor.value = '#FF6B9D';
      if (accentColor) accentColor.value = '#4DA3E0';
      if (buttonsColor) buttonsColor.value = '#9C27B0';
      
      this.updateCustomColors({
        primary: '#FF6B9D',
        accent: '#4DA3E0'
      });
      
      // Reset button colors
      this.updateButtonsColorFromValue('#9C27B0');
      
      // Clear Instagram colors (reset to no custom styling)
      await this.clearInstagramColors();
      
      await this.saveSettings();
      
      if (resetBtn) {
        resetBtn.textContent = 'Reset!';
        setTimeout(() => {
          resetBtn.textContent = originalText;
          resetBtn.disabled = false;
        }, 1500);
      }
      
      this.logAction('settings reset', 'all settings reset to defaults and Instagram colors cleared');
    } catch (error) {
      console.error('failed to reset settings:', error);
      if (resetBtn) {
        resetBtn.textContent = 'Failed!';
        setTimeout(() => {
          resetBtn.textContent = originalText;
          resetBtn.disabled = false;
        }, 1500);
      }
    }
  }
  
  async applyColorsToInstagram() {
    // Determine which button was clicked for feedback
    const frontBtn = document.getElementById('apply-instagram-btn');
    const backBtn = document.getElementById('apply-instagram-btn-back');
    
    let activeBtn = null;
    let originalText = '';
    
    if (this.isFlipped && backBtn) {
      activeBtn = backBtn;
      originalText = backBtn.textContent;
    } else if (!this.isFlipped && frontBtn) {
      activeBtn = frontBtn;  
      originalText = frontBtn.textContent;
    }

    if (activeBtn) {
      activeBtn.textContent = 'Applying...';
      activeBtn.disabled = true;
    }

    try {
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      
      if (tabs.length === 0) {
        if (activeBtn) {
          activeBtn.textContent = 'No IG tabs!';
          setTimeout(() => {
            activeBtn.textContent = originalText;
            activeBtn.disabled = false;
          }, 2000);
        }
        return;
      }

      const instagramColorPicker = document.getElementById('instagram-color');
      
      const colors = {
        primary: instagramColorPicker ? instagramColorPicker.value : '#E4405F'
      };

      let successCount = 0;
      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
          await chrome.tabs.sendMessage(tab.id, { 
            action: 'applyColorsToInstagram', 
            colors: colors 
          });
          successCount++;
        } catch (error) {
          try {
            await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ['important/instagram.js']
            });
            await new Promise(resolve => setTimeout(resolve, 500));
            await chrome.tabs.sendMessage(tab.id, { 
              action: 'applyColorsToInstagram', 
              colors: colors 
            });
            successCount++;
          } catch (retryError) {
            console.error(`Failed to apply colors to tab ${tab.id}:`, retryError);
          }
        }
      }

      if (activeBtn) {
        if (successCount === tabs.length) {
          activeBtn.textContent = 'Applied!';
        } else if (successCount > 0) {
          activeBtn.textContent = `Applied ${successCount}/${tabs.length}`;
        } else {
          activeBtn.textContent = 'Failed!';
        }

        setTimeout(() => {
          activeBtn.textContent = originalText;
          activeBtn.disabled = false;
        }, 2500);
      }

    } catch (error) {
      console.error('failed to apply colors to instagram:', error);
      if (activeBtn) {
        activeBtn.textContent = 'Error!';
        setTimeout(() => {
          activeBtn.textContent = originalText;
          activeBtn.disabled = false;
        }, 2000);
      }
    }
  }
  
  // Removed clearStats - not needed in new design
  
  async clearLogs() {
    const clearBtn = document.getElementById('clear-logs-btn');
    const originalText = clearBtn ? clearBtn.textContent : '';
    
    try {
      await chrome.storage.local.set({ spicyJollofLogs: [] });
      
      if (clearBtn) {
        clearBtn.textContent = 'Cleared!';
        setTimeout(() => {
          clearBtn.textContent = originalText;
        }, 1500);
      }
      
      this.logAction('logs cleared', 'all logs removed');
    } catch (error) {
      console.error('failed to clear logs:', error);
      if (clearBtn) {
        clearBtn.textContent = 'Failed!';
        setTimeout(() => {
          clearBtn.textContent = originalText;
        }, 1500);
      }
    }
  }
  
  async resetAll() {
    const resetBtn = document.getElementById('reset-all-btn');
    const originalText = resetBtn ? resetBtn.textContent : '';
    
    if (resetBtn) {
      resetBtn.textContent = 'Resetting...';
      resetBtn.disabled = true;
    }
    
    try {
      // Clear all storage including applied themes
      await ssClear();
      try { await chrome.storage.local.clear(); } catch {}
      
      // Clear themes from Instagram tabs
      const tabs = await chrome.tabs.query({ url: '*://www.instagram.com/*' });
      for (const tab of tabs) {
        try {
          await chrome.tabs.sendMessage(tab.id, { action: 'clearTheme' });
        } catch (error) {
          console.log('Could not clear theme from tab:', tab.id);
        }
      }
      
      // Reset to defaults
      await this.loadStorageData();
      this.updateUI();
      
      if (resetBtn) {
        resetBtn.textContent = 'Reset!';
        setTimeout(() => {
          resetBtn.textContent = originalText;
          resetBtn.disabled = false;
        }, 2000);
      }
      
      this.logAction('complete reset', 'all data and settings cleared including applied themes');
    } catch (error) {
      console.error('failed to reset all:', error);
      if (resetBtn) {
        resetBtn.textContent = 'Failed!';
        setTimeout(() => {
          resetBtn.textContent = originalText;
          resetBtn.disabled = false;
        }, 2000);
      }
    }
  }
  
  // q. Enhanced logs functionality
  async getEnhancedLogs() {
    try {
      const [logs, tracking] = await Promise.all([
        chrome.storage.local.get('spicyJollofLogs'),
        chrome.storage.local.get('spicyJollofTracking')
      ]);
      
      const logData = logs.spicyJollofLogs || [];
      const trackingData = tracking.spicyJollofTracking || [];

      return {
        extension: 'SpicyJollof',
        exportTime: new Date().toISOString(),
        version: '2.0',
        logs: logData,
        userActions: trackingData,
        stats: this.stats,
        followerStats: this.followerStats,
        settings: {
          downloadMode: this.downloadMode,
          theme: document.getElementById('theme-dropdown')?.value || 'unknown',
          customColors: {
            primary: document.getElementById('primary-color')?.value || '#4a90e2',
            accent: document.getElementById('accent-color')?.value || '#7b68ee'
          }
        },
        summary: {
          totalLogs: logData.length,
          totalActions: trackingData.length,
          downloads: trackingData.filter(t => t.action === 'download').length,
          copies: trackingData.filter(t => t.action === 'copy').length,
          newTabs: trackingData.filter(t => t.action === 'open_tab').length
        }
      };
    } catch (error) {
      console.error('failed to get enhanced logs:', error);
      return { error: 'Failed to retrieve logs' };
    }
  }
}

// o. initialize popup when dom is loaded - SINGLE INSTANTIATION
document.addEventListener('DOMContentLoaded', () => {
  new PopupController();
});