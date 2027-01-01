import { moved } from '@/components/admin/posts/moved';

export default async function Page({ params, searchParams }: { params: Promise<{ postId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return moved(`/admin/posts/${encodeURIComponent((await params).postId)}`, searchParams);
}
