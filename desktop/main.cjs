const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require('electron');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openDatabase } = require('./database.cjs');

app.setName('Exam Studio');
const directory = path.join(app.getPath('appData'), 'Exam Studio');
app.setPath('userData', directory);
const page = path.join(__dirname, '../dist/index.html');
const pageUrl = pathToFileURL(page).href;
let window;
let database;

function createWindow() {
  window = new BrowserWindow({
    width: 1240, height: 860, minWidth: 370, minHeight: 550,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../dist/logo-desktop.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  window.on('closed', () => { window = null; });
  return window.loadFile(page);
}

function handle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame?.url.split('#')[0] !== pageUrl) {
      throw new Error('Nguồn yêu cầu không hợp lệ.');
    }
    return handler(...args);
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    mkdirSync(directory, { recursive: true });
    database = openDatabase(path.join(directory, 'exam-studio.sqlite3'));
    handle('exam:read', () => database.read());
    handle('exam:write', (revision, data) => database.write(revision, data));
    handle('exam:open-data-folder', () => shell.openPath(directory));
    handle('exam:open-feedback', url => {
      const issueForm = 'https://github.com/Binh205/Exam-Studio/issues/new?';
      if (typeof url !== 'string' || !url.startsWith(issueForm) || url.length > 2000 || /[\x00-\x1f\x7f]/.test(url)) {
        throw new Error('Địa chỉ gửi góp ý không hợp lệ.');
      }
      return shell.openExternal(url);
    });
    await createWindow();
    app.on('activate', () => { if (!window) void createWindow(); });
  }).catch(error => {
    dialog.showErrorBox('Exam Studio', String(error.message));
    app.quit();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('will-quit', () => database?.close());
}
