import { moved } from '@/components/admin/posts/moved';

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) { return moved('/admin/posts/new', searchParams); }
