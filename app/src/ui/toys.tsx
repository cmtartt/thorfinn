// The floating button, and the sheet a toy opens in. What the toys are is up to the site's pack.
import { useRouter } from 'expo-router';
import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Share } from 'react-native';
import pack from '@site-pack';
import toys from '@site-toys';
import { startPost } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Button, Icon, Row, Sheet, space, useColors, type IconName } from './kit.tsx';

const listed = pack.toys.filter((toy) => toys[toy.id]);

export function Toys() {
  const c = useColors();
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null); // 'menu', or a toy's id
  if (!listed.length) return null;
  const only = listed.length === 1 ? listed[0]! : null;
  const toy = listed.find((x) => x.id === open);
  const Toy = toy && toys[toy.id];
  const close = () => setOpen(null);
  return (
    <>
      <Pressable role="button" aria-label={only?.label ?? t('toys')} {...({ title: only?.label ?? t('toys') } as object)} onPress={() => setOpen(only?.id ?? 'menu')}
        style={{ position: 'absolute', right: space.l, bottom: space.l, width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary, boxShadow: `0 2px 8px ${c.text}4d` }}>
        <Icon name={(only?.icon ?? 'extension') as IconName} tone="onPrimary" size={26} />
      </Pressable>
      {open === 'menu' ? (
        <Sheet title={t('toys')} onClose={close}>
          {listed.map((x) => <Button key={x.id} icon={x.icon as IconName} label={x.label} onPress={() => setOpen(x.id)} />)}
          <Button kind="quiet" label={t('close')} onPress={close} />
        </Sheet>
      ) : null}
      {Toy ? (
        <Sheet title={toy.label} onClose={close} wide={toy.wide}>
          <Toy post={(text) => { close(); router.navigate('/'); startPost(text); }} />
          <Button kind="quiet" label={t('close')} onPress={close} />
        </Sheet>
      ) : null}
    </>
  );
}

/** Copies on the web. Phones offer their share menu, which has Copy in it. */
export function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => setDone(false), [text]);
  const copy = () => { (Platform.OS === 'web' ? navigator.clipboard.writeText(text).then(() => setDone(true)) : Share.share({ message: text })).catch(() => {}); };
  return <Button icon={done ? 'check' : 'content-copy'} label={t(done ? 'copied' : 'copy')} onPress={copy} />;
}

// The phone apps don't exist yet. They will need a save dialog and a file picker here; until then there is no button that does nothing.
const web = Platform.OS === 'web';
function save(blob: Blob | null, file: string) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads text under a file name of its own. Made in the browser, so nothing is sent anywhere. */
export function SaveText({ label, file, text }: { label: string; file: string; text: (() => string) | null }) {
  // Not saved as JSON or plain text, because some phones would then put their own ending behind the name.
  return web ? <Button icon="save" label={label} disabled={!text} onPress={() => { if (text) save(new Blob([text()], { type: 'application/octet-stream' }), file); }} /> : null;
}

const LARGEST = 1_000_000; // bytes
/** Reads a text file the person picks. It stays in the browser. `text` is null when it's too large or can't be read. */
export function OpenText({ label, onOpen }: { label: string; onOpen: (file: { name: string; text: string | null }) => void }) {
  const chooser = useRef<HTMLInputElement>(null);
  const latest = useRef(onOpen); // reading takes a moment
  latest.current = onOpen;
  useEffect(() => () => { latest.current = () => {}; }, []);
  if (!web) return null;
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const text = file.size > LARGEST ? null : await file.text().catch(() => null);
    input.value = ''; // so the same file can be picked again
    latest.current({ name: file.name, text });
  };
  return (
    <>
      {/* No `accept`: some phones grey out every file with an ending they don't know. */}
      {createElement('input', { ref: chooser, type: 'file', 'data-testid': 'text-file', 'aria-hidden': true, tabIndex: -1, style: { display: 'none' }, onChange: (e: { target: HTMLInputElement }) => void pick(e.target) })}
      <Button icon="folder-open" label={label} onPress={() => chooser.current?.click()} />
    </>
  );
}

const LONGEST = 2048; // the longer side of a PNG, in pixels

/** Downloads a drawing as SVG or PNG: one filled path, black on a see-through background. Made in the browser, so nothing is sent anywhere. */
export function SaveDrawing({ name, drawing }: { name: string; drawing: { d: string; box: { x: number; y: number; w: number; h: number } } | null }) {
  if (!web) return null;
  const svg = () => {
    if (!drawing) return;
    const { d, box } = drawing;
    const [x, y, w, h] = [box.x, box.y, box.w, box.h].map((n) => Math.round(n * 100) / 100);
    save(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"><path d="${d}"/></svg>\n`], { type: 'image/svg+xml' }), `${name}.svg`);
  };
  const png = () => {
    if (!drawing) return;
    const { d, box } = drawing;
    const k = LONGEST / Math.max(box.w, box.h);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(box.w * k), height: Math.round(box.h * k) });
    const pen = canvas.getContext('2d')!;
    pen.scale(k, k);
    pen.translate(-box.x, -box.y);
    pen.fill(new Path2D(d));
    canvas.toBlob((blob) => save(blob, `${name}.png`), 'image/png');
  };
  return (
    <Row style={{ flexWrap: 'wrap' }}>
      <Button icon="download" label={t('save_svg')} onPress={svg} disabled={!drawing} />
      <Button icon="download" label={t('save_png')} onPress={png} disabled={!drawing} />
    </Row>
  );
}
