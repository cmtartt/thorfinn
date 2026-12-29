// The floating button, and the sheet a toy opens in. What the toys are is up to the site's pack.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, Share } from 'react-native';
import pack from '@site-pack';
import toys from '@site-toys';
import { startPost } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Button, Icon, Sheet, space, useColors, type IconName } from './kit.tsx';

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
        <Sheet title={toy.label} onClose={close}>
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
