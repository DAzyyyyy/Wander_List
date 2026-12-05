import { Image, type ImageProps } from 'react-native';
import type { PhotoSource } from './photo';

export function PoiImage({ source, ...props }: Omit<ImageProps, 'source'> & { source: PhotoSource }) {
  return <Image {...props} source={source} />;
}
