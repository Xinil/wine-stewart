/**
 * Copies text to the clipboard on web.
 *
 * `navigator.clipboard` only exists in a secure context, so a cellar served over plain HTTP on a
 * LAN address (http://192.168.x.x:4000) has no Clipboard API at all — the reason a silent
 * `clipboard.writeText` produced no error but copied nothing. When the API is missing (or denied) we
 * fall back to a hidden textarea plus `execCommand("copy")`, which still works from a user gesture.
 *
 * Returns false when neither path worked, so the UI can tell the user to copy manually instead of
 * claiming success.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof document === "undefined" || typeof window === "undefined") return false;

  if (window.isSecureContext && typeof navigator !== "undefined" && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or the document was not focused — fall through to the legacy path.
    }
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}
