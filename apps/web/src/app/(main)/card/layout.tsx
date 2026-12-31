// Saved card pages must read current files after explicit Save. Static export temporarily
// excludes this route config while generating its fixed collection snapshot.
export const dynamic = 'force-dynamic';
export default function CardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
