import { useEffect, useState } from 'react';

// Sample files for Studio's preview only (docs/ENVELOPE_DESIGN.md, "Attachments"): nothing here is ever sent. The real files
// are chosen on the create page, and each becomes a page in the envelope.
const SAMPLES = [
  { id: 'sample-1', number: 1, name: 'Contract-signed.pdf', type: 'application/pdf', size: 2516582 },
  { id: 'sample-2', number: 2, name: 'Door-photo.jpg', type: 'image/jpeg', size: 1153434 },
  { id: 'sample-3', number: 3, name: 'Rota-december.xlsx', type: 'application/vnd.ms-excel', size: 88064 },
];

/** How many sample files the preview has (0 to 3), which are still in the stack, and the page being shown. */
export default function useSampleFiles(t) {
  const [count, setCount] = useState(0);
  const [torn, setTorn] = useState([]);
  const [page, setPage] = useState(0);
  const files = SAMPLES.slice(0, count).filter((f) => !torn.includes(f.id));

  // a torn-up last page: the one before it comes back into view
  useEffect(() => { setPage((p) => Math.min(p, files.length)); }, [files.length]);

  const reset = () => { setTorn([]); setPage(0); };
  const changeCount = (n) => { setCount(n); reset(); };
  const tear = (id) => setTorn((list) => (list.includes(id) ? list : [...list, id]));
  const clip = count === 1 ? t('envelope.attachmentOne') : t('envelope.attachmentMany', { count });
  const labels = { clip, file: t('envelope.file'), download: t('view.fileDownload'), downloading: t('view.downloading'), small: t('envelope.pageSmall') };
  return { count, setCount: changeCount, files, page, setPage, tear, reset, labels };
}
