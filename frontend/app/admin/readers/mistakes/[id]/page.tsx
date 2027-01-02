import OneMistake from './OneMistake';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OneMistake at='/admin/readers/mistakes/[id]' id={(await params).id} />;
}
