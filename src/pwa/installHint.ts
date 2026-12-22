export interface BrowserInfo {
  userAgent: string;
  maxTouchPoints: number;
}

/** How to install by hand, for browsers that never offer an install prompt of their own */
export function getInstallHint({ userAgent, maxTouchPoints }: BrowserInfo): string {
  // iPads report themselves as Macs, but no Mac has a touch screen
  const isMac = /Macintosh/.test(userAgent) && maxTouchPoints <= 1;
  const isIos = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && !isMac);
  if (isIos) return 'Tap Share (it may be under the ••• button), then Add to Home Screen.';
  if (/Android/.test(userAgent)) {
    return 'Open your browser menu, then tap Install app or Add to Home screen.';
  }
  if (/Chrome\//.test(userAgent)) {
    return 'Click the install icon in the address bar, or look for Install in the browser menu.';
  }
  if (isMac && /Safari\//.test(userAgent)) {
    return 'Open the File menu, then click Add to Dock.';
  }
  return 'Open this page in Chrome or Edge to install it.';
}
