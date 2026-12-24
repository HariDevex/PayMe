import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';
import { LocalPostgres } from './postgresManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = Boolean(process.env.PAYME_DEV_URL);

let mainWindow = null;
let apiServer = null;
let localPostgres = null;
let isQuitting = false;

function applyCsp() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = isDev
      ? "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:*";
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0B1120',
    title: 'PayMe',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? process.env.PAYME_DEV_URL : null;
    if (!isDev || !url.startsWith(allowed)) event.preventDefault();
  });

  if (isDev) {
    mainWindow.loadURL(process.env.PAYME_DEV_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

async function startBackend() {
  let connectionString = process.env.PAYME_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    localPostgres = new LocalPostgres(path.join(app.getPath('userData'), 'database'));
    connectionString = await localPostgres.start();
  }
  apiServer = await startServer({
    connectionString,
    port: 0,
    runDbMigrations: true,
    logRequests: isDev,
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  ipcMain.handle('payme:get-config', () => ({
    apiBaseUrl: apiServer?.baseUrl ?? null,
    appVersion: app.getVersion(),
    platform: process.platform,
    isDev,
  }));

  app.whenReady().then(async () => {
    try {
      await startBackend();
      applyCsp();
      createWindow();
    } catch (error) {
      console.error('[startup]', error);
      dialog.showErrorBox(
        'PayMe could not start',
        `${error.message}\n\nPayMe needs its local database to run. Please verify the installation and try again.`,
      );
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && apiServer) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', (event) => {
    if (isQuitting) return;
    isQuitting = true;
    event.preventDefault();
    (async () => {
      try {
        if (apiServer) await apiServer.close();
      } catch (error) {
        console.error('[shutdown] api close failed', error.message);
      }
      try {
        if (localPostgres) localPostgres.stop();
      } catch (error) {
        console.error('[shutdown] postgres stop failed', error.message);
      }
      app.exit(0);
    })();
  });
}
