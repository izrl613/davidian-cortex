const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

let mainWindow;

// Enhanced: Data collection and AI synthesis modules
const { architectAI } = require('../backend/core/architect-ai');
const pathModule = require('node:path');

// Storage paths
const USER_DATA_PATH = app.getPath('userData');
const REPORTS_DIR = path.join(USER_DATA_PATH, 'reports');

if (!fs.existsSync(REPORTS_DIR)) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
}

// Enhanced: Cloud storage managers
class CloudManager {
  constructor() {
    this.iCloudNotes = [];
    this.oneDriveFolders = [];
    this.googleDriveFolders = [];
    this.notebookLMNotes = [];
  }

  async loadiCloudNotes() {
    // Simulated iCloud Notes import - in production would use Apple APIs
    const notesPath = path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~Notes');
    if (fs.existsSync(notesPath)) {
      const files = fs.readdirSync(notesPath, { recursive: true });
      // Parse .notes or exported text files
      this.iCloudNotes = files
        .filter(f => f.endsWith('.txt') || f.endsWith('.md'))
        .map(f => ({
          name: f,
          source: 'iCloud Notes',
          kind: 'Note',
          text: fs.readFileSync(path.join(notesPath, f), 'utf-8').slice(0, 5000)
        }));
    }
    return this.iCloudNotes;
  }

  async importOneDriveFolder(folderPath) {
    if (fs.existsSync(folderPath)) {
      const files = this.recursiveRead(folderPath);
      this.oneDriveFolders.push(...files);
      return files;
    }
    return [];
  }

  async importGoogleDriveFolder(folderPath) {
    if (fs.existsSync(folderPath)) {
      const files = this.recursiveRead(folderPath);
      this.googleDriveFolders.push(...files);
      return files;
    }
    return [];
  }

  recursiveRead(dir) {
    const results = [];
    const list = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of list) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        results.push(...this.recursiveRead(fullPath));
      } else {
        try {
          const content = fs.readFileSync(fullPath, 'utf-8').slice(0, 5000);
          results.push({ name: item.name, path: fullPath, text: content, source: 'OneDrive' });
        } catch { /* skip binary */ }
      }
    }
    return results;
  }

  async importNotebookLM() {
    // In production: Connect to NotebookLM API
    const notebooklmPath = path.join(os.homedir(), '.notebooklm');
    if (fs.existsSync(notebooklmPath)) {
      const profiles = fs.readdirSync(notebooklmPath);
      for (const profile of profiles) {
        const profilePath = path.join(notebooklmPath, profile);
        if (fs.existsSync(profilePath)) {
          const files = fs.readdirSync(profilePath, { recursive: true });
          this.notebookLMNotes.push(...files
            .filter(f => f.endsWith('.txt') || f.endsWith('.md'))
            .map(f => ({
              name: f,
              source: 'NotebookLM',
              kind: 'Notebook',
              text: fs.readFileSync(path.join(profilePath, f), 'utf-8').slice(0, 5000)
            })));
        }
      }
    }
    return this.notebookLMNotes;
  }
}

// Enhanced: Identity Vector Collector
class IdentityVectorCollector {
  constructor() {
    this.vectors = new Map();
    this.MIN_VECTORS = 16;
  }

  async collectVector(moduleId, packet) {
    if (!this.vectors.has(moduleId)) {
      this.vectors.set(moduleId, []);
    }
    this.vectors.get(moduleId).push(packet);
  }

  async getSynthesis(userId) {
    const userStore = this.vectors.get(userId);
    if (!userStore || userStore.size < this.MIN_VECTORS) {
      throw new Error(`Incomplete identity: ${userStore?.size || 0}/${this.MIN_VECTORS} vectors collected.`);
    }

    // Convert to array for LLM
    const vectors = Array.from(userStore.entries()).map(([mod, packets]) => ({
      module: mod,
      packets: packets
    }));

    // Call MCP Server / qwen3-vl:4b
    const result = await ipcMain.handle('call-qwen3-vl-4b', {
      vectors,
      operation: 'synthesize_identity'
    });

    if (result.error) throw new Error(`Synthesis failed: ${result.error}`);

    return {
      summary: result.response,
      timestamp: new Date().toISOString(),
      modelUsed: 'qwen3-vl:4b'
    };
  }

  async finalizeReport(userId, authPayload) {
    // Verify passkey
    const { passkeyHandler } = require('./auth/passkey-handler');
    const isVerified = await passkeyHandler.handleVerifyAuthentication(userId, authPayload)
      .catch(() => false);

    if (!isVerified) {
      throw new Error('Critical Security Failure: Passkey verification required.');
    }

    const synthesis = await this.getSynthesis(userId);

    const reportPath = path.join(REPORTS_DIR, `sovereign_report_${userId}.pdf`);
    this.generatePdf(userId, synthesis, reportPath);

    return {
      success: true,
      reportPath,
      hash: require('crypto').createHash('sha256').update(reportPath).digest('hex')
    };
  }

  generatePdf(userId, synthesis, path) {
    const content = `
      =========================================
      SOVEREIGN DIGITAL IDENTITY REPORT
      =========================================
      User ID: ${userId}
      Status: FULLY VERIFIED (16/16 VECTORS)

      Synthesis from Architect AI (qwen3-vl:4b):
      ${synthesis.summary}

      Timestamp: ${synthesis.timestamp}
      Model: ${synthesis.modelUsed}
      =========================================
    `;
    fs.writeFileSync(path, content);
  }
}

// Initialize modules
const cloudManager = new CloudManager();
const identityCollector = new IdentityVectorCollector();

// Create window
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1000,
    minHeight: 700,
    title: 'DAVIDIAN CORTEX — Aaron David (Israel David)',
    backgroundColor: '#080a12',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, '..', 'preload.cjs')
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'frontend', 'dist', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Enhanced: IPC handlers for AI and cloud operations
  ipcMain.handle('cloud-load-iclnotes', async () => {
    return await cloudManager.loadiCloudNotes();
  });

  ipcMain.handle('cloud-import-onedrive', async (_, folderPath) => {
    return await cloudManager.importOneDriveFolder(folderPath);
  });

  ipcMain.handle('cloud-import-googledrive', async (_, folderPath) => {
    return await cloudManager.importGoogleDriveFolder(folderPath);
  });

  ipcMain.handle('cloud-import-notebooklm', async () => {
    return await cloudManager.importNotebookLM();
  });

  ipcMain.handle('identity-collect-vector', async (_, moduleId, packet) => {
    await identityCollector.collectVector(moduleId, packet);
    return { success: true, collected: identityCollector.vectors.size };
  });

  ipcMain.handle('identity-synthesize', async (_, userId) => {
    return await identityCollector.getSynthesis(userId);
  });

  ipcMain.handle('identity-finalize-report', async (_, userId, authPayload) => {
    return await identityCollector.finalizeReport(userId, authPayload);
  });

  ipcMain.handle('digital-life-review', async () => {
    // Comprehensive review of all data sources
    const files = mainWindow?.webContents?.executeJavaScript ?
      await mainWindow.webContents.executeJavaScript('window.store.getState().files') : [];
    const notes = mainWindow?.webContents?.executeJavaScript ?
      await mainWindow.webContents.executeJavaScript('window.store.getState().notes') : [];
    const projects = mainWindow?.webContents?.executeJavaScript ?
      await mainWindow.webContents.executeJavaScript('window.store.getState().projects') : [];

    // Combine all sources
    const allSources = [
      ...files.map(f => ({ ...f, source: f.source || 'Local files' })),
      ...notes.map(n => ({ ...n, source: n.source || 'Notes' })),
      ...projects.map(p => ({ ...p, source: p.source || 'Project' }))
    ];

    // Call qwen3-vl:4b for comprehensive review
    const reviewResult = await ipcMain.handle('call-qwen3-vl-4b', {
      operation: 'digital_life_review',
      data: allSources
    });

    return {
      itemCount: allSources.length,
      sources: allSources.map(s => ({
        name: s.name,
        source: s.source,
        kind: s.kind,
        size: s.size
      })),
      aiReview: reviewResult.response || 'Review in progress'
    };
  });

  ipcMain.handle('get-profile', async () => {
    return await mainWindow.webContents.executeJavaScript ? 
      await mainWindow.webContents.executeJavaScript('window.store.getState().profileName') : 'Israel David';
  });
}

app.whenReady().then(() => {
  app.setName('DAVIDIAN CORTEX');
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});