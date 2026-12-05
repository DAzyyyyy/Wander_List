import { useEffect, useEffectEvent, useState } from 'react';
import { Image, type ImageProps } from 'react-native';
import type { PhotoSource } from './photo';

export function PoiImage({ source, onError, ...props }: Omit<ImageProps, 'source'> & { source: PhotoSource }) {
  const { uri } = source;
  const authorization = source.headers.Authorization;
  const [result, setResult] = useState<{ request: string; url: string | null }>();

  useEffect(() => {
    const controller = new AbortController();
    async function resolvePhoto() {
      try {
        const endpoint = new URL(uri);
        endpoint.searchParams.set('format', 'json');
        const response = await fetch(endpoint, {
          headers: { Authorization: authorization },
          signal: controller.signal,
          redirect: 'error',
        });
        if (!response.ok) throw new Error(`Photo lookup failed (${response.status})`);
        const { url } = await response.json();
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('Invalid photo URL');
        if (!controller.signal.aborted) setResult({ request: uri, url });
      } catch {
        if (!controller.signal.aborted) setResult({ request: uri, url: null });
      }
    }
    void resolvePhoto();
    return () => controller.abort();
  }, [uri, authorization]);

  const reportFailure = useEffectEvent(() => {
    onError?.({ nativeEvent: { error: 'Could not resolve photo' } } as Parameters<NonNullable<ImageProps['onError']>>[0]);
  });
  useEffect(() => {
    if (result?.request === uri && result.url === null) reportFailure();
  }, [result, uri]);

  if (result?.request !== uri || !result.url) return null;
  return <Image {...props} source={{ uri: result.url }} onError={onError} />;
}
