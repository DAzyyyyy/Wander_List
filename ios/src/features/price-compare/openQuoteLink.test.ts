import { describe, expect, it, vi } from 'vitest';
import { openQuoteLink, type LinkingAdapter } from './openQuoteLink';

const quote = {
  deep_link: 'ctrip://flight/search',
  web_fallback: 'https://flights.ctrip.com/search',
};

function adapter(canOpen = true): LinkingAdapter & {
  canOpenURL: ReturnType<typeof vi.fn>;
  openURL: ReturnType<typeof vi.fn>;
} {
  return {
    canOpenURL: vi.fn().mockResolvedValue(canOpen),
    openURL: vi.fn().mockResolvedValue(true),
  };
}

describe('openQuoteLink', () => {
  it('opens the native deep link when its app is installed', async () => {
    const linking = adapter(true);
    await expect(openQuoteLink(quote, linking, 'ios')).resolves.toBe('deep-link');
    expect(linking.openURL).toHaveBeenCalledWith(quote.deep_link);
  });

  it('falls back to the website when the app is unavailable', async () => {
    const linking = adapter(false);
    await expect(openQuoteLink(quote, linking, 'ios')).resolves.toBe('web-fallback');
    expect(linking.openURL).toHaveBeenCalledWith(quote.web_fallback);
  });

  it('falls back when canOpenURL rejects', async () => {
    const linking = adapter();
    linking.canOpenURL.mockRejectedValueOnce(new Error('query scheme not allowed'));
    await expect(openQuoteLink(quote, linking, 'android')).resolves.toBe('web-fallback');
    expect(linking.openURL).toHaveBeenCalledWith(quote.web_fallback);
  });

  it('falls back when opening the installed app fails', async () => {
    const linking = adapter(true);
    linking.openURL.mockRejectedValueOnce(new Error('app rejected URL')).mockResolvedValueOnce(true);
    await expect(openQuoteLink(quote, linking, 'ios')).resolves.toBe('web-fallback');
    expect(linking.openURL).toHaveBeenLastCalledWith(quote.web_fallback);
  });

  it('uses the website directly on web', async () => {
    const linking = adapter(true);
    await expect(openQuoteLink(quote, linking, 'web')).resolves.toBe('web-fallback');
    expect(linking.canOpenURL).not.toHaveBeenCalled();
    expect(linking.openURL).toHaveBeenCalledWith(quote.web_fallback);
  });
});
