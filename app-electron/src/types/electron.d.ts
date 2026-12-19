import type { ElectronAPI } from '../preload';

declare global {
  interface WebviewElement extends HTMLElement {
    canGoBack(): boolean
    canGoForward(): boolean
    goBack(): void
    goForward(): void
    reload(): void
    loadURL(url: string): Promise<void>
    getURL(): string
    getTitle(): string
    executeJavaScript<T = unknown>(code: string): Promise<T>
  }

  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
