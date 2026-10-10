export type QuoteLink = {
  deep_link: string;
  web_fallback: string;
};

export type LinkingAdapter = {
  canOpenURL: (url: string) => Promise<boolean>;
  openURL: (url: string) => Promise<unknown>;
};

export type QuoteLinkResult = 'deep-link' | 'web-fallback';

function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export async function openQuoteLink(
  quote: QuoteLink,
  linking: LinkingAdapter,
  platform: string,
): Promise<QuoteLinkResult> {
  const deepLink = quote.deep_link.trim();
  const fallback = quote.web_fallback.trim();

  if (!isWebUrl(fallback)) throw new Error('Missing secure web fallback');

  if (platform === 'web' || !deepLink || isWebUrl(deepLink)) {
    await linking.openURL(isWebUrl(deepLink) ? deepLink : fallback);
    return isWebUrl(deepLink) ? 'deep-link' : 'web-fallback';
  }

  try {
    if (await linking.canOpenURL(deepLink)) {
      try {
        await linking.openURL(deepLink);
        return 'deep-link';
      } catch {
        // The handler disappeared or rejected the request; continue to Safari/browser.
      }
    }
  } catch {
    // canOpenURL rejects when native query visibility is unavailable; fallback is still safe.
  }

  await linking.openURL(fallback);
  return 'web-fallback';
}
