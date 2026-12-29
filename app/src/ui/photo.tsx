import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { api, ApiFailure, sendPicture } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Banner } from './people.tsx';
import { Button, Problem, Row, Sheet, space, Txt, useColors, useRadius } from './kit.tsx';

const FACE = 272;
const kinds = {
  avatar: { out: { w: 1024, h: 1024 }, title: 'photo_title', remove: 'photo_remove' },
  banner: { out: { w: 1500, h: 500 }, title: 'banner_title', remove: 'banner_remove' },
} as const;

/** Choose, position and upload a picture. `path` is where it goes, and `current` is what's there now. */
export function PhotoSheet({ kind, path, current, preview, onSaved, onClose }: {
  kind: keyof typeof kinds; path: string; current: string | null; preview?: ReactNode; onSaved: () => Promise<unknown>; onClose: () => void;
}) {
  const { out, title, remove } = kinds[kind];
  const c = useColors();
  const radius = useRadius();
  const { width: screen } = useWindowDimensions();
  // The frame the picture is moved around in. A banner's is as wide as the sheet has room for.
  const [W, H] = kind === 'avatar' ? [FACE, FACE] : [Math.min(408, screen - 2 * (space.l + space.xl) - 4), Math.min(408, screen - 2 * (space.l + space.xl) - 4) / 3];
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0.5, y: 0.5 }); // the point of the picture in the middle of the frame
  const chooser = useRef<HTMLInputElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (Platform.OS !== 'web') return <Sheet title={t(title)} onClose={onClose}><Txt>{t('photo_web_only')}</Txt><Button label={t('close')} onPress={onClose} /></Sheet>;

  const scale = size ? Math.max(W / size.w, H / size.h) * zoom : 1; // at least covers the frame
  const [w, h] = size ? [size.w * scale, size.h * scale] : [0, 0];
  const keepInside = (p: { x: number; y: number }, width = w, height = h) => ({
    x: Math.min(1 - W / 2 / width, Math.max(W / 2 / width, p.x)), y: Math.min(1 - H / 2 / height, Math.max(H / 2 / height, p.y)),
  });
  const middle = size ? keepInside(at) : at;
  const left = W / 2 - middle.x * w;
  const top = H / 2 - middle.y * h;
  const move = (dx: number, dy: number) => setAt(keepInside({ x: middle.x - dx / w, y: middle.y - dy / h }));

  const save = async () => {
    const done = await run(async () => {
      // Redrawing the chosen part here means the original file, and the location inside it, never leaves the device.
      const canvas = document.createElement('canvas');
      canvas.width = out.w;
      canvas.height = out.h;
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = c.surface;
      pen.fillRect(0, 0, out.w, out.h);
      const k = out.w / W;
      pen.drawImage(image.current!, left * k, top * k, w * k, h * k);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      if (!blob) throw new ApiFailure('unreadable_picture');
      await sendPicture(path, blob);
      await onSaved();
    });
    if (done) onClose();
  };
  return (
    <Sheet title={t(title)} onClose={onClose}>
      {createElement('input', {
        ref: chooser, type: 'file', accept: 'image/jpeg,image/png,image/webp', style: { display: 'none' }, 'data-testid': 'photo-file',
        onChange: (e: { target: HTMLInputElement }) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) { setSize(null); setZoom(1); setAt({ x: 0.5, y: 0.5 }); setUrl(URL.createObjectURL(file)); void run(async () => {}); }
        },
      })}
      {url ? (
        <View style={{ alignItems: 'center', gap: space.m }}>
          {createElement('div', {
            role: 'group', tabIndex: 0, 'aria-label': t('photo_move'),
            style: { width: W, height: H, position: 'relative', overflow: 'hidden', borderRadius: kind === 'avatar' ? W / 2 : radius * 2, background: c.border, cursor: 'grab', touchAction: 'none' },
            onPointerDown: (e: PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; },
            onPointerMove: (e: PointerEvent) => { if (!drag.current) return; move(e.clientX - drag.current.x, e.clientY - drag.current.y); drag.current = { x: e.clientX, y: e.clientY }; },
            onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; },
            onKeyDown: (e: KeyboardEvent) => { const d = ({ ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] } as Record<string, [number, number]>)[e.key]; if (d) { e.preventDefault(); move(...d); } },
          }, createElement('img', {
            ref: image, src: url, alt: '', draggable: false, style: { position: 'absolute', left, top, width: w || undefined, height: h || undefined, maxWidth: 'none', visibility: size ? 'visible' : 'hidden' },
            onLoad: (e: { currentTarget: HTMLImageElement }) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }),
            onError: () => { setUrl(null); void run(async () => { throw new ApiFailure('unreadable_picture'); }); },
          }))}
          <Txt kind="small" tone="mutedText">{t('photo_move')}</Txt>
          <Row gap={space.m}><Txt kind="small">{t('photo_zoom')}</Txt>
            {createElement('input', { type: 'range', min: 1, max: 4, step: 0.05, value: zoom, 'aria-label': t('photo_zoom'), style: { width: 180, height: 44, accentColor: c.link }, onChange: (e: { target: HTMLInputElement }) => setZoom(Number(e.target.value)) })}
          </Row>
        </View>
      ) : <View style={{ alignItems: 'center' }}>{preview ?? <Banner id={current} />}</View>}
      {kind === 'banner' ? <Txt kind="small" tone="mutedText">{t('banner_hint')}</Txt> : null}
      <Txt kind="small" tone="mutedText">{t('photo_privacy')}</Txt>
      <Problem error={error} />
      <Button icon="photo-library" label={t('photo_choose')} onPress={() => chooser.current?.click()} />
      {current && !url ? <Button icon="delete-outline" label={t(remove)} busy={busy} onPress={async () => { if (await run(async () => { await api('DELETE', path); await onSaved(); })) onClose(); }} /> : null}
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} />{url ? <Button kind="primary" label={t('photo_use')} disabled={!size} busy={busy} onPress={save} /> : null}</Row>
    </Sheet>
  );
}
