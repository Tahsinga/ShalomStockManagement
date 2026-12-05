import { useLocation } from 'react-router-dom';
import { Construction } from 'lucide-react';
import { SEARCH_INDEX } from '@/components/nav';
import { PageHeader } from '@/components/page';
import { Card } from '@/components/ui/card';

export default function Placeholder() {
  const { pathname } = useLocation();
  const page = SEARCH_INDEX.find((p) => p.url === pathname);
  return (
    <>
      <PageHeader title={page?.title ?? 'CrunchNum'} />
      <Card className="p-12 flex flex-col items-center text-center">
        <div className="bg-primary/10 p-4 rounded-full mb-4">
          <Construction className="h-8 w-8 text-primary" />
        </div>
        <h3 className="text-lg font-semibold">This page is being rebuilt</h3>
        <p className="text-sm text-muted-foreground mt-1">It will look the same as the live site once it's done.</p>
      </Card>
    </>
  );
}
