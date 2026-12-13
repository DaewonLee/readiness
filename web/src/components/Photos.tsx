import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { BackIcon, CameraIcon, ChevronRightIcon, CloseIcon } from '../icons';
import { prepareImage } from '../image';
import { putPhoto, setThumb, useThumbs } from '../store';
import { toast } from '../toast';
import type { Photo } from '../types';

const fullImages = new Map<string, string | null>();

export function Photos({ tab, itemId, photos, canEdit }: { tab: string; itemId: string; photos: Photo[]; canEdit: boolean }) {
  const thumbs = useThumbs(photos.map((p) => p.id));
  const [viewing, setViewing] = useState<number | null>(null);
  const [chosen, setChosen] = useState<File[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (!photos.length && !canEdit) return null;

  return (
    <section className="photos" aria-label="Photos">
      <div className="photo-grid">
        {photos.map((photo, i) => {
          const src = thumbs.get(photo.id);
          return (
            <button key={photo.id} type="button" className="thumb" onClick={() => setViewing(i)} aria-label={`Open photo ${i + 1}`}>
              {src ? <img src={src} alt={photo.caption || `Photo ${i + 1}`} /> : src === null ? <span className="thumb-missing">?</span> : <span className="shimmer" />}
            </button>
          );
        })}
        {canEdit && (
          <button type="button" className="thumb add" onClick={() => input.current?.click()}>
            <CameraIcon />
            <span>Add photo</span>
          </button>
        )}
      </div>
      {/* accept="image/*" without "capture" lets phones offer both the camera and the photo library */}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) setChosen(files);
        }}
      />
      {chosen && <UploadDialog tab={tab} itemId={itemId} files={chosen} onClose={() => setChosen(null)} />}
      {viewing !== null && photos[viewing] && (
        <PhotoViewer photos={photos} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
      )}
    </section>
  );
}

function UploadDialog({ tab, itemId, files, onClose }: { tab: string; itemId: string; files: File[]; onClose: () => void }) {
  const [remaining, setRemaining] = useState(files);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = remaining.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [remaining]);

  useEscape(() => !busy && onClose());

  async function upload() {
    setError('');
    let left = remaining;
    let done = 0;
    while (left.length) {
      setBusy(remaining.length > 1 ? `Uploading ${done + 1} of ${remaining.length}…` : 'Uploading…');
      try {
        const prepared = await prepareImage(left[0]);
        const photo = await api.uploadPhoto(tab, itemId, prepared.image, prepared.thumb, caption);
        setThumb(photo.id, prepared.thumb);
        fullImages.set(photo.id, prepared.image);
        putPhoto(tab, itemId, photo);
      } catch (err) {
        setRemaining(left);
        setError((err as Error).message);
        setBusy(null);
        return;
      }
      left = left.slice(1);
      done++;
    }
    toast(done === 1 ? 'Photo added' : `${done} photos added`);
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="upload-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="upload-title">{remaining.length === 1 ? 'Add photo' : `Add ${remaining.length} photos`}</h2>
        <div className="upload-previews">
          {previews.map((src) => (
            <img key={src} src={src} alt="" />
          ))}
        </div>
        <label htmlFor="caption">Caption (optional)</label>
        <input id="caption" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. after trimming" disabled={!!busy} />
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose} disabled={!!busy}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={upload} disabled={!!busy}>
            {busy || (error ? 'Try again' : 'Upload')}
          </button>
        </div>
      </div>
    </div>
  );
}

function PhotoViewer({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const photo = photos[index];
  const thumbs = useThumbs([photo.id]);
  const [, rerender] = useState(0);
  const full = fullImages.get(photo.id);

  useEffect(() => {
    if (fullImages.has(photo.id)) return;
    let live = true;
    api.getPhotos([photo.id], 'full').then(
      (r) => {
        fullImages.set(photo.id, r[photo.id] ?? null);
        if (live) rerender((n) => n + 1);
      },
      (err) => live && toast((err as Error).message, 'error'),
    );
    return () => {
      live = false;
    };
  }, [photo.id]);

  useEscape(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length, onIndex]);

  const src = full || thumbs.get(photo.id) || undefined;
  const when = photo.uploadedAt ? photo.uploadedAt.replace(/:\d\d$/, '') : '';

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Photo">
      <div className="viewer-bar">
        <span>
          {index + 1} / {photos.length}
        </span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </div>
      <div className="viewer-stage">
        {src ? <img src={src} alt={photo.caption || 'Photo'} /> : full === null ? <p>This photo can't be loaded.</p> : <div className="spinner light" />}
        {!full && src && <div className="spinner light corner" />}
        {index > 0 && (
          <button type="button" className="viewer-nav prev" onClick={() => onIndex(index - 1)} aria-label="Previous photo">
            <BackIcon />
          </button>
        )}
        {index < photos.length - 1 && (
          <button type="button" className="viewer-nav next" onClick={() => onIndex(index + 1)} aria-label="Next photo">
            <ChevronRightIcon />
          </button>
        )}
      </div>
      <div className="viewer-caption">
        {photo.caption && <p>{photo.caption}</p>}
        <p className="viewer-meta">
          {[photo.uploadedBy, when].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>
  );
}

function useEscape(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ref.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
