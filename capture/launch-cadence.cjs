const path = require('node:path');
const { app, dialog, ipcMain } = require('electron');

const appRoot = process.env.CADENCE_CAPTURE_APP;
const projectPath = process.env.CADENCE_CAPTURE_PROJECT;
const profilePath = process.env.CADENCE_CAPTURE_PROFILE;
const exportPath = process.env.CADENCE_CAPTURE_MIDI;

app.setPath('userData', profilePath);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.on('browser-window-created', (_event, window) => {
  window.webContents.on('will-prevent-unload', (event) => event.preventDefault());
});

// Supply the approved paths at the OS-picker boundary. Cadence still imports,
// edits, encodes and writes the project through its built Electron application.
const originalOpenDialog = dialog.showOpenDialog.bind(dialog);
dialog.showOpenDialog = (...args) => {
  if (args.at(-1).title === 'Open Cadence Project or MIDI File') {
    return Promise.resolve({ canceled: false, filePaths: [projectPath] });
  }
  return originalOpenDialog(...args);
};

const originalSaveDialog = dialog.showSaveDialog.bind(dialog);
dialog.showSaveDialog = (...args) => {
  if (args.at(-1).defaultPath === 'signal_bloom.mid') {
    return Promise.resolve({ canceled: false, filePath: exportPath });
  }
  return originalSaveDialog(...args);
};

// Isolate the bundled app's MCP port from any open Cadence sessions.
const originalHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) => {
  if (channel === 'mcp:setEnabled') {
    originalHandle(channel, (event, request) => handler(event, { ...request, enabled: false }));
    return;
  }
  originalHandle(channel, handler);
};

require(path.join(appRoot, 'dist-electron', 'main.cjs'));
