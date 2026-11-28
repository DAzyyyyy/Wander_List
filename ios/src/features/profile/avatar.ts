import type { ImagePickerAsset } from 'expo-image-picker';
import { decode } from 'base64-arraybuffer';
import { supabase } from '@/core/supabase/client';

const AVATAR_BUCKET = 'avatars';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export async function uploadAvatar(userId: string, asset: ImagePickerAsset): Promise<string> {
  // React Native 的 Blob / FormData 在 Supabase Storage 中兼容性不稳定。
  // ImagePicker 的 base64 是裁剪压缩后的 JPEG，不再拿 iPhone 原图大小误判。
  if (!asset.base64) throw new Error('读取压缩后的头像失败');
  const body = decode(asset.base64);
  if (body.byteLength > MAX_AVATAR_BYTES) throw new Error('图片不能超过 5 MB');

  const path = `${userId}/avatar`;
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, body, {
    contentType: 'image/jpeg',
    cacheControl: '3600',
    upsert: true,
  });
  if (error) throw error;

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}
