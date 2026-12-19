import { contextBridge, ipcRenderer } from 'electron';
import type { NoteTab, PresetSite, QiList, StashEntry, StoreData, WindowSizes } from './shared/schema';

export type TempTabCommand =
  | { action: 'new' }
  | { action: 'close' }
  | { action: 'open'; url: string };

export type SwitcherAction = 'next' | 'prev' | 'commit' | 'cancel';

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api = {
  loadStore: (): Promise<StoreData> => ipcRenderer.invoke('store:load'),
  saveWebsites: (websites: PresetSite[]): Promise<void> => ipcRenderer.invoke('store:saveWebsites', websites),
  saveWindowSizes: (sizes: WindowSizes): Promise<void> => ipcRenderer.invoke('store:saveWindowSizes', sizes),
  saveScratchTabs: (tabs: NoteTab[], lastTabNumber: number): Promise<void> =>
    ipcRenderer.invoke('store:saveScratchTabs', tabs, lastTabNumber),
  saveLists: (lists: QiList[]): Promise<void> => ipcRenderer.invoke('store:saveLists', lists),
  saveListsSync: (lists: QiList[]): boolean => ipcRenderer.sendSync('store:saveListsSync', lists),
  saveSearchUrl: (searchUrl: string): Promise<void> => ipcRenderer.invoke('store:saveSearchUrl', searchUrl),
  listStash: (): Promise<StashEntry[]> => ipcRenderer.invoke('stash:list'),
  searchStash: (query: string): Promise<StashEntry[]> => ipcRenderer.invoke('stash:search', query),
  readStash: (name: string): Promise<string> => ipcRenderer.invoke('stash:read', name),
  saveStash: (title: string, content: string): Promise<string> => ipcRenderer.invoke('stash:save', title, content),
  deleteStash: (name: string): Promise<void> => ipcRenderer.invoke('stash:delete', name),
  openStashFolder: (): Promise<string> => ipcRenderer.invoke('stash:openFolder'),
  onSwitchTab: (callback: (shortcut: number) => void) => subscribe('switch-tab', callback),
  onTempTab: (callback: (command: TempTabCommand) => void) => subscribe('temp-tab', callback),
  setSwitcherOpen: (open: boolean) => ipcRenderer.send('switcher:open', open),
  onSwitcher: (callback: (action: SwitcherAction) => void) => subscribe('switcher', callback),
};

export type ElectronAPI = typeof api;

contextBridge.exposeInMainWorld('electronAPI', api);
