export type TextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; value: string; href: string };

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

function normalizeSafeHref(rawUrl: string): string | null {
  const candidate = rawUrl.toLowerCase().startsWith('www.') ? `https://${rawUrl}` : rawUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function splitTrailingPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';

  while (url.length > 0) {
    const match = url.match(TRAILING_PUNCTUATION);
    if (!match) break;

    const lastChar = url[url.length - 1];
    // Preserve balanced closing parentheses inside URLs (e.g. Wikipedia links)
    if (lastChar === ')') {
      const openCount = (url.match(/\(/g) || []).length;
      const closeCount = (url.match(/\)/g) || []).length;
      if (closeCount <= openCount) break;
    }

    trailing = lastChar + trailing;
    url = url.slice(0, -1);
  }

  return { url, trailing };
}

/**
 * Splits plain text into safe plain-text and external link segments (http/https only).
 */
export function parseTextLinks(text: string): TextSegment[] {
  if (!text) return [];

  const segments: TextSegment[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += value;
    } else {
      segments.push({ type: 'text', value });
    }
  };
  let lastIndex = 0;
  URL_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawMatch = match[0];

    if (start > lastIndex) {
      pushText(text.slice(lastIndex, start));
    }

    const { url, trailing } = splitTrailingPunctuation(rawMatch);
    const href = normalizeSafeHref(url);

    if (href) {
      segments.push({ type: 'link', value: url, href });
      pushText(trailing);
    } else {
      pushText(rawMatch);
    }

    lastIndex = start + rawMatch.length;
  }

  if (lastIndex < text.length) {
    pushText(text.slice(lastIndex));
  }

  return segments;
}
