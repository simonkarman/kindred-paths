import { notFound } from 'next/navigation';
import { Tour } from './tour';

export const metadata = { title: 'Harbor · Guided tour' };

export default function TourPage() {
  if (!process.env.KP_DEMO || process.env.NEXT_PUBLIC_KP_STATIC === 'true') notFound();
  return <Tour sample={process.env.KP_DEMO === 'sample'} configured={!!process.env.ANTHROPIC_API_KEY} />;
}
