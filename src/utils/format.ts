const ONE_MIB = 1024 * 1024;
const ONE_KIB = 1024;

export function formatBytes(bytes: number): string {
  if (bytes >= ONE_MIB) {
    return `${(bytes / ONE_MIB).toFixed(2)} MiB`;
  }
  if (bytes >= ONE_KIB) {
    return `${(bytes / ONE_KIB).toFixed(1)} KiB`;
  }
  return `${bytes.toLocaleString()} B`;
}

export function formatExactBytes(bytes: number): string {
  return `${bytes.toLocaleString()} bytes`;
}

export function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function isSafeGithubHref(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && (parsed.hostname === 'github.com' || parsed.hostname === 'www.github.com');
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
