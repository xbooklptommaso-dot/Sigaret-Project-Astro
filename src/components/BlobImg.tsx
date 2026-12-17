import { useBlobUrl } from "@/hooks";

export function BlobImg({ blob, alt, className }: { blob: Blob | null | undefined; alt: string; className?: string }) {
  const url = useBlobUrl(blob);
  if (!url) return null;
  return <img src={url} alt={alt} className={className} />;
}
