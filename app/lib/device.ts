// "Mozilla/5.0 (Linux; Android 14) … Chrome/130" → "Android · Chrome"
export function deviceName(ua?: string) {
  if (!ua) return "";
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Firefox\//.test(ua) ? "Firefox" : "";
  return [os, browser].filter(Boolean).join(" · ") || ua.slice(0, 40);
}
