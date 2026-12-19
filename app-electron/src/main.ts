import { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen, shell } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { StoreDataSchema, type StashEntry, type StoreData } from './shared/schema';
import { DEFAULT_STORE, parseStoreFile } from './shared/store-file';

// Forge-generated globals
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string;
declare const MAIN_WINDOW_VITE_NAME: string;

// --- Persistent Store ---

function getStorePath(): string {
  return path.join(app.getPath('userData'), 'qi-data.json');
}

function storeFileMode(storePath: string): number {
  try {
    return fs.statSync(storePath).mode & 0o777;
  } catch {
    return 0o600;
  }
}

function syncDir(dir: string): void {
  // Windows cannot fsync a directory handle; rename durability there is best-effort.
  if (process.platform === 'win32') return;
  const dirFd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(dirFd);
  } finally {
    fs.closeSync(dirFd);
  }
}

// Unique temp files survive a crash. Drop leftovers whose pid is gone so they do not pile up.
function cleanupStaleStoreTemps(): void {
  const storePath = getStorePath();
  const dir = path.dirname(storePath);
  const prefix = `${path.basename(storePath)}.`;
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  const tmpName = new RegExp(
    `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.tmp$`,
  );
  for (const name of names) {
    const match = tmpName.exec(name);
    if (!match) continue;
    const pid = Number(match[1]);
    try {
      process.kill(pid, 0);
      continue;
    } catch {
      // Process is gone, so this temp file is leftover from a crash.
    }
    try { fs.unlinkSync(path.join(dir, name)); } catch { /* already removed */ }
  }
}

// A missing store is a first launch. A store that exists but can't be parsed is moved aside
// before falling back to defaults: the renderer saves right after loading, which would
// otherwise overwrite the user's data with the defaults. Other read errors are thrown, so
// nothing gets written over a file we could not read.
function readStore(): StoreData {
  const storePath = getStorePath();
  let raw: string;
  try {
    raw = fs.readFileSync(storePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(DEFAULT_STORE);
    throw err;
  }
  try {
    return parseStoreFile(JSON.parse(raw));
  } catch (err) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = storePath.replace(/\.json$/, `.corrupt-${stamp}.json`);
    fs.renameSync(storePath, backup);
    console.error(`Qi: could not parse ${storePath}, moved it to ${backup}`, err);
    return structuredClone(DEFAULT_STORE);
  }
}

// Write to a unique temporary file, flush it to disk, then rename it over the store. The
// rename is atomic, so a crash leaves either the old store or the new one, never a partial
// file. writeFileSync writes every byte; a raw writeSync can return a short count.
function writeStore(data: StoreData): void {
  const storePath = getStorePath();
  const tmpPath = `${storePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmpPath, 'w', storeFileMode(storePath));
    fs.writeFileSync(fd, JSON.stringify(data, null, 2), 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmpPath, storePath);
    syncDir(path.dirname(storePath));
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed or never opened cleanly */ }
    }
    try { fs.unlinkSync(tmpPath); } catch { /* temp file may already be gone */ }
    throw err;
  }
}

// --- Stash (raw .txt files on disk) ---

function getStashDir(): string {
  const dir = path.join(app.getPath('userData'), 'stash');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Resolve a renderer-supplied filename to a path inside the stash dir (no traversal)
function stashPath(name: string): string {
  const base = path.basename(name);
  if (!base.endsWith('.txt')) throw new Error(`Invalid stash file: ${name}`);
  return path.join(getStashDir(), base);
}

function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
}

function listStash(): StashEntry[] {
  const dir = getStashDir();
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, size: stat.size, mtime: stat.mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

// Case-insensitive match on filename or content; content matches carry a snippet.
// Async reads so large HTML stashes don't block the main process (shortcuts, window).
async function searchStash(query: string): Promise<StashEntry[]> {
  const q = query.trim().toLowerCase();
  if (!q) return listStash();
  const dir = getStashDir();
  const results: StashEntry[] = [];
  for (const entry of listStash()) {
    let content: string;
    try {
      content = await fs.promises.readFile(path.join(dir, entry.name), 'utf-8');
    } catch {
      continue; // skip files deleted or unreadable mid-search
    }
    const idx = content.toLowerCase().indexOf(q);
    if (idx !== -1) {
      const start = Math.max(0, idx - 40);
      const end = Math.min(content.length, idx + q.length + 60);
      const snippet = content.slice(start, end).replace(/\s+/g, ' ').trim();
      results.push({ ...entry, snippet: `${start > 0 ? '…' : ''}${snippet}${end < content.length ? '…' : ''}` });
    } else if (entry.name.toLowerCase().includes(q)) {
      results.push(entry);
    }
  }
  return results;
}

function saveStash(title: string, content: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '');
  const stem = `${stamp}_${slugify(title)}`;
  let name = `${stem}.txt`;
  for (let i = 2; fs.existsSync(path.join(getStashDir(), name)); i++) {
    name = `${stem}-${i}.txt`;
  }
  fs.writeFileSync(path.join(getStashDir(), name), content, 'utf-8');
  return name;
}

// --- Window Management ---

let mainWindow: BrowserWindow | null = null;

// Set on quit, so the macOS close handler lets the window close instead of hiding it
let isQuitting = false;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    alwaysOnTop: true,
    title: 'Qi',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  // Follow the user across desktops (macOS Spaces / Linux workspaces) so the
  // toggle shortcut always acts on the desktop they are looking at
  mainWindow.setVisibleOnAllWorkspaces(true);

  mainWindow.once('ready-to-show', () => mainWindow!.show());

  // On macOS, hide instead of destroying so Alt+Space / dock click can restore
  if (process.platform === 'darwin') {
    mainWindow.on('close', (e) => {
      if (!isQuitting) {
        e.preventDefault();
        mainWindow!.hide();
      }
    });
  }

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  // Links in rendered markdown notes open in the system browser, never in a new app window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Block Chromium's default Alt+Arrow navigation (back/forward)
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.alt && !input.control && !input.meta && !input.shift) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(input.key)) {
        _event.preventDefault();
      }
    }
    handleInput(_event, input);
  });

  // Webview guest pages have their own webContents, so the same shortcuts are intercepted there.
  // A link that asks for a new window opens in the temporary tab instead; no window is ever created.
  mainWindow.webContents.on('did-attach-webview', (_event, webviewContents) => {
    webviewContents.on('before-input-event', handleInput);
    webviewContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) mainWindow?.webContents.send('temp-tab', { action: 'open', url });
      else if (/^mailto:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
  });

  // Releasing Alt can't reach a window that lost focus or was hidden, so close the switcher
  const cancelSwitcher = () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('switcher', 'cancel');
  };
  mainWindow.on('blur', cancelSwitcher);
  mainWindow.on('hide', cancelSwitcher);
}

// Whether the view switcher is showing. Set on Alt+Tab, then kept in step by the renderer,
// which also closes it on a click.
let switcherOpen = false;

// Shortcuts that work the same on the host page and inside a focused webview
function handleInput(event: Electron.Event, input: Electron.Input): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const send = (channel: string, arg: unknown) => mainWindow!.webContents.send(channel, arg);

  // Cmd/Ctrl+digit jumps to a site
  if (input.type === 'keyDown' && (input.meta || input.control) && !input.alt && !input.shift) {
    const num = parseInt(input.key, 10);
    if (num >= 1 && num <= 9) {
      event.preventDefault();
      send('switch-tab', num);
    }
  }

  // Cmd/Ctrl+T opens a temporary tab, Cmd/Ctrl+W closes it
  if (input.type === 'keyDown' && (input.meta || input.control) && !input.alt && !input.shift) {
    const key = input.key.toLowerCase();
    if (key === 't' || key === 'w') {
      event.preventDefault();
      send('temp-tab', { action: key === 't' ? 'new' : 'close' });
    }
  }

  // View switcher: hold Alt, Tab or Shift+Tab moves the highlight, releasing Alt switches.
  // While it is open, Enter switches and Escape closes it, with or without Alt held.
  // The renderer ignores a commit or cancel when the switcher is closed.
  if (input.type === 'keyDown' && input.key === 'Tab' && input.alt && !input.meta && !input.control) {
    event.preventDefault();
    switcherOpen = true;
    send('switcher', input.shift ? 'prev' : 'next');
  } else if (input.type === 'keyDown' && switcherOpen && (input.key === 'Enter' || input.key === 'Escape')) {
    // Keep the key from also reaching the focused field, where Escape can discard an edit
    event.preventDefault();
    send('switcher', input.key === 'Enter' ? 'commit' : 'cancel');
  } else if (input.type === 'keyUp' && input.key === 'Alt') {
    send('switcher', 'commit');
  }
}

// --- Window Snapping ---

type SnapDirection = 'left' | 'right' | 'top' | 'bottom';

function snapWindow(direction: SnapDirection): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { windowSizes } = readStore();
  const display = screen.getDisplayMatching(mainWindow.getBounds());
  const { x, y, width, height } = display.workArea;

  const bounds: Record<SnapDirection, Electron.Rectangle> = {
    left: { x, y, width: Math.round(width * windowSizes.leftWidth / 100), height },
    right: {
      x: x + width - Math.round(width * windowSizes.rightWidth / 100),
      y,
      width: Math.round(width * windowSizes.rightWidth / 100),
      height,
    },
    top: { x, y, width, height: Math.round(height * windowSizes.topHeight / 100) },
    bottom: {
      x,
      y: y + height - Math.round(height * windowSizes.bottomHeight / 100),
      width,
      height: Math.round(height * windowSizes.bottomHeight / 100),
    },
  };

  mainWindow.setBounds(bounds[direction]);
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function toggleVisibility(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

// --- IPC Handlers ---

function registerIpc(): void {
  ipcMain.handle('store:load', () => readStore());

  // Payloads from the renderer cross a process boundary, so each is checked before it is stored
  const fields = StoreDataSchema.shape;
  const save = (patch: Partial<StoreData>) => writeStore({ ...readStore(), ...patch });

  ipcMain.handle('store:saveWebsites', (_e, websites: unknown) => {
    save({ websites: fields.websites.parse(websites) });
  });

  ipcMain.handle('store:saveWindowSizes', (_e, sizes: unknown) => {
    save({ windowSizes: fields.windowSizes.parse(sizes) });
  });

  ipcMain.handle('store:saveScratchTabs', (_e, tabs: unknown, lastTabNumber: unknown) => {
    save({ scratchTabs: fields.scratchTabs.parse(tabs), lastTabNumber: fields.lastTabNumber.parse(lastTabNumber) });
  });

  ipcMain.handle('store:saveLists', (_e, lists: unknown) => {
    save({ lists: fields.lists.parse(lists) });
  });

  // Blocking variant for the renderer's unload flush: an async invoke may not finish before teardown.
  // A sync handler must always set returnValue, or the renderer is left waiting.
  ipcMain.on('store:saveListsSync', (e, lists: unknown) => {
    const parsed = fields.lists.safeParse(lists);
    if (parsed.success) save({ lists: parsed.data });
    e.returnValue = parsed.success;
  });

  ipcMain.handle('store:saveSearchUrl', (_e, searchUrl: unknown) => {
    save({ searchUrl: fields.searchUrl.parse(searchUrl) });
  });

  ipcMain.on('switcher:open', (_e, open: boolean) => {
    switcherOpen = open === true;
  });

  ipcMain.handle('stash:list', () => listStash());
  ipcMain.handle('stash:search', (_e, query: string) => searchStash(query));
  ipcMain.handle('stash:read', (_e, name: string) => fs.readFileSync(stashPath(name), 'utf-8'));
  ipcMain.handle('stash:save', (_e, title: string, content: string) => saveStash(title, content));
  ipcMain.handle('stash:delete', (_e, name: string) => fs.rmSync(stashPath(name), { force: true }));
  ipcMain.handle('stash:openFolder', () => shell.openPath(getStashDir()));
}

// --- Global Shortcuts ---

function registerShortcuts(): void {
  globalShortcut.register('Alt+Space', toggleVisibility);

  globalShortcut.register('Alt+Enter', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // With the view switcher open, Enter picks the highlighted view even while Alt is held
    if (switcherOpen) {
      mainWindow.webContents.send('switcher', 'commit');
    } else {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  globalShortcut.register('Alt+Left', () => snapWindow('left'));
  globalShortcut.register('Alt+Right', () => snapWindow('right'));
  globalShortcut.register('Alt+Up', () => snapWindow('top'));
  globalShortcut.register('Alt+Down', () => snapWindow('bottom'));

  // Block Chromium's default Alt+Left/Right (back/forward navigation)
  app.on('browser-window-created', (_e, win) => {
    win.webContents.on('before-input-event', (_event, input) => {
      if (input.alt && !input.control && !input.meta && !input.shift) {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(input.key)) {
          _event.preventDefault();
        }
      }
    });
  });

  // Tab shortcuts: createWindow() intercepts Cmd/Ctrl+1..9 in before-input-event
  // and forwards them to the renderer over IPC.
}

// --- App Lifecycle ---

app.whenReady().then(() => {
  cleanupStaleStoreTemps();

  // Packaged builds get the icon from icon.icns; in dev the Dock would show Electron's default
  if (!app.isPackaged && process.platform === 'darwin') {
    app.dock?.setIcon(path.join(__dirname, '../../assets/icon.png'));
  }

  // Remove default menu so Cmd+digit shortcuts pass through to webContents
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ]));

  registerIpc();
  createWindow();
  registerShortcuts();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
