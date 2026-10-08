const { withAndroidManifest } = require('expo/config-plugins');

const schemes = ['ctrip', 'taobaotravel', 'alipay'];

module.exports = function withExternalLinkSchemes(config) {
  return withAndroidManifest(config, (nextConfig) => {
    const manifest = nextConfig.modResults.manifest;
    const queries = manifest.queries ?? [];
    const existing = new Set(
      queries.flatMap((query) => (query.intent ?? []).flatMap((intent) =>
        (intent.data ?? []).map((data) => data.$?.['android:scheme']).filter(Boolean))),
    );

    for (const scheme of schemes) {
      if (existing.has(scheme)) continue;
      queries.push({
        intent: [{
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          category: [{ $: { 'android:name': 'android.intent.category.BROWSABLE' } }],
          data: [{ $: { 'android:scheme': scheme } }],
        }],
      });
    }
    manifest.queries = queries;
    return nextConfig;
  });
};
