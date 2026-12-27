import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { api, ApiFailure, sendPicture } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { useMe, useSession } from '../lib/session.tsx';
import { t } from '../lib/text.ts';
import { Avatar } from './people.tsx';
import { Button, Problem, Row, Sheet, space, Txt, useColors } from './kit.tsx';

const VIEW = 272;
const OUT = 1024;

/** Choose, position and upload a profile picture. */
export function PhotoSheet({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const { refresh } = useSession();
  const c = useColors();
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0.5, y: 0.5 }); // the point of the picture in the middle of the frame
  const chooser = useRef<HTMLInputElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (Platform.OS !== 'web') return <Sheet title={t('photo_title')} onClose={onClose}><Txt>{t('photo_web_only')}</Txt><Button label={t('close')} onPress={onClose} /></Sheet>;

  const scale = size ? (VIEW / Math.min(size.w, size.h)) * zoom : 1;
  const [w, h] = size ? [size.w * scale, size.h * scale] : [0, 0];
  const keepInside = (p: { x: number; y: number }, width = w, height = h) => ({
    x: Math.min(1 - VIEW / 2 / width, Math.max(VIEW / 2 / width, p.x)), y: Math.min(1 - VIEW / 2 / height, Math.max(VIEW / 2 / height, p.y)),
  });
  const middle = size ? keepInside(at) : at;
  const left = VIEW / 2 - middle.x * w;
  const top = VIEW / 2 - middle.y * h;
  const move = (dx: number, dy: number) => setAt(keepInside({ x: middle.x - dx / w, y: middle.y - dy / h }));

  const save = async () => {
    const done = await run(async () => {
      // Redrawing the square here means the original file, and the location inside it, never leaves the device.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = OUT;
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = c.surface;
      pen.fillRect(0, 0, OUT, OUT);
      const k = OUT / VIEW;
      pen.drawImage(image.current!, left * k, top * k, w * k, h * k);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      if (!blob) throw new ApiFailure('unreadable_picture');
      await sendPicture('/me/avatar', blob);
      await refresh();
    });
    if (done) onClose();
  };
  return (
    <Sheet title={t('photo_title')} onClose={onClose}>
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
            style: { width: VIEW, height: VIEW, position: 'relative', overflow: 'hidden', borderRadius: VIEW / 2, background: c.border, cursor: 'grab', touchAction: 'none' },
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
      ) : <View style={{ alignItems: 'center' }}><Avatar person={me} size={120} /></View>}
      <Txt kind="small" tone="mutedText">{t('photo_privacy')}</Txt>
      <Problem error={error} />
      <Button icon="photo-library" label={t('photo_choose')} onPress={() => chooser.current?.click()} />
      {me.avatarId && !url ? <Button icon="delete-outline" label={t('photo_remove')} busy={busy} onPress={async () => { if (await run(async () => { await api('DELETE', '/me/avatar'); await refresh(); })) onClose(); }} /> : null}
      <Row style={{ justifyContent: 'flex-end' }}><Button label={t('cancel')} onPress={onClose} />{url ? <Button kind="primary" label={t('photo_use')} disabled={!size} busy={busy} onPress={save} /> : null}</Row>
    </Sheet>
  );
}
