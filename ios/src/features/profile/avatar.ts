import type { ImagePickerAsset } from 'expo-image-picker';
import { supabase } from '@/core/supabase/client';

const AVATAR_BUCKET = 'avatars';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export async function uploadAvatar(userId: string, asset: ImagePickerAsset): Promise<string> {
  if (asset.fileSize && asset.fileSize > MAX_AVATAR_BYTES) {
    throw new Error('图片不能超过 5 MB');
  }
  const response = await fetch(asset.uri);
  if (!response.ok) throw new Error('读取图片失败');
  const body = await response.arrayBuffer();
  if (body.byteLength > MAX_AVATAR_BYTES) throw new Error('图片不能超过 5 MB');

  const path = `${userId}/avatar`;
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, body, {
    contentType: asset.mimeType ?? 'image/jpeg',
    upsert: true,
  });
  if (error) throw error;

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}
