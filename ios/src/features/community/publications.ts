import type { Market } from '@/core/models';
import { supabase } from '@/core/supabase/client';

export type Publication = {
  id: string;
  city: string;
  market?: Market;
  duration: number;
  author: string | null;
  rating: number;
  review: string;
  days: { day: number; stops: { title: string; kind: string }[] }[];
};

export async function loadPublications(): Promise<Publication[]> {
  const { data, error } = await supabase.rpc('list_community_publications');
  if (error) throw error;
  return (data ?? []) as Publication[];
}
