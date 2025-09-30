// logging system for spicy jollof
// keeps track of everything that happens so we can debug issues

class SpicyLogger {
  constructor() {
    this.maxLogs = 2000;
    this.logKey = 'spicyJollofLogs';
    this.enabled = true;
    this.pendingWrites = [];
    this.writeTimeout = null;
  }

  // a. logs regular actions like downloads, button clicks etc
  async logAction(action, details = '') {
    if (!this.enabled) return;

    const logEntry = {
      timestamp: new Date().toISOString(),
      type: 'action',
      action: action,
      details: details,
      url: window.location.href
    };

    this.queueWrite(logEntry);
    console.log(`[spicy jollof] ${action}:`, details);
  }

  // b. logs errors when stuff breaks
  async logError(action, error) {
    if (!this.enabled) return;

    const logEntry = {
      timestamp: new Date().toISOString(),
      type: 'error', 
      action: action,
      details: error.toString(),
      url: window.location.href,
      stack: error.stack || 'no stack trace'
    };

    this.queueWrite(logEntry);
    console.error(`[spicy jollof] ERROR ${action}:`, error);
  }

  // c. logs download attempts with success failure
  async logDownload(type, url, filename, success = true, error = null) {
    const logEntry = {
      timestamp: new Date().toISOString(),
      type: 'download',
      action: success ? 'download_success' : 'download_failed',
      details: `${type} - ${filename || 'unknown'} - ${url}`,
      success: success,
      error: error ? error.toString() : null
    };

    this.queueWrite(logEntry);

    if (success) {
      console.log(`[spicy jollof] downloaded ${type}:`, filename);
    } else {
      console.error(`[spicy jollof] download failed:`, error);
    }
  }

  // d. batched write system to avoid storage spam
  queueWrite(logEntry) {
    this.pendingWrites.push(logEntry);

    if (this.writeTimeout) {
      clearTimeout(this.writeTimeout);
    }

    this.writeTimeout = setTimeout(() => {
      this.flushWrites();
    }, 1000);
  }

  async flushWrites() {
    if (this.pendingWrites.length === 0) return;

    try {
      const logs = await chrome.storage.local.get(this.logKey);
      const logArray = logs[this.logKey] || [];

      logArray.push(...this.pendingWrites);

      if (logArray.length > this.maxLogs) {
        logArray.splice(0, logArray.length - this.maxLogs);
      }

      await chrome.storage.local.set({ [this.logKey]: logArray });
      this.pendingWrites = [];
    } catch (error) {
      console.error('failed to flush logs:', error);
    }
  }

  // e. gets all logs for copying to clipboard
  async getAllLogs() {
    await this.flushWrites();
    try {
      const logs = await chrome.storage.local.get(this.logKey);
      return logs[this.logKey] || [];
    } catch (error) {
      console.error('failed to get logs:', error);
      return [];
    }
  }

  // f. formats logs as readable text
  async getFormattedLogs() {
    const logs = await this.getAllLogs();
    return logs.map(log => {
      const timestamp = new Date(log.timestamp).toLocaleString();
      const type = log.type.toUpperCase();
      const details = log.details || '';
      return `[${timestamp}] ${type}: ${log.action} - ${details}`;
    }).join('\n');
  }

  // g. clears all logs
  async clearLogs() {
    try {
      await chrome.storage.local.set({ [this.logKey]: [] });
      this.pendingWrites = [];
      console.log('[spicy jollof] logs cleared');
    } catch (error) {
      console.error('failed to clear logs:', error);
    }
  }

  // h. toggles logging on off
  toggleLogging() {
    this.enabled = !this.enabled;
    console.log(`[spicy jollof] logging ${this.enabled ? 'enabled' : 'disabled'}`);
    return this.enabled;
  }
}

// i. create global logger instance
const logger = new SpicyLogger();

logger.logAction('page_loaded', `instagram page: ${window.location.pathname}`);

window.spicyJollofLogger = logger;