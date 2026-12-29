import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import pack from '@site-pack';
import { api, type Reacted } from '../lib/api.ts';
import { useAction } from '../lib/data.ts';
import { t } from '../lib/text.ts';
import { Icon, Problem, Row, space, Txt, useColors, type IconName } from './kit.tsx';

/** One button per reaction in the site's pack. Tapping yours again takes it back. */
export function Reactions({ path, item }: { path: string; item: Reacted }) {
  const c = useColors();
  const [now, setNow] = useState<Reacted>(item);
  const { busy, error, run } = useAction();
  useEffect(() => { setNow({ reactions: item.reactions, yourReaction: item.yourReaction }); }, [item]);
  if (!pack.reactions.length) return null;
  const choose = async (id: string) => {
    const before = now;
    const next = before.yourReaction === id ? null : id;
    const count = (which: string | null, by: number) => (which ? { [which]: Math.max(0, (before.reactions[which] ?? 0) + by) } : {});
    // Shows at once, and goes back if the server says no.
    if (!busy) setNow({ yourReaction: next, reactions: { ...before.reactions, ...count(before.yourReaction, -1), ...count(next, 1) } });
    if (!busy && !(await run(() => (next ? api('PUT', `${path}/reaction`, { reaction: next }) : api('DELETE', `${path}/reaction`))))) setNow(before);
  };
  return (
    <View style={{ gap: space.xs }}>
      <View role="group" aria-label={t('reactions')}>
        <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
          {pack.reactions.map((r) => {
            const on = now.yourReaction === r.id;
            const n = now.reactions[r.id] ?? 0;
            return (
              <Pressable key={r.id} role="button" aria-label={n ? t('reaction_count', { label: r.label, n }) : r.label} {...({ 'aria-pressed': on, title: r.label } as object)} onPress={() => choose(r.id)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: 44, minWidth: 44, paddingHorizontal: space.s, borderRadius: 22, borderWidth: 1.5, borderColor: on ? c.link : 'transparent', backgroundColor: on ? c.surface : 'transparent' }}>
                {r.icon ? <Icon name={r.icon as IconName} tone={on ? 'link' : 'mutedText'} size={20} /> : <Txt style={{ fontSize: 18 }}>{r.emoji}</Txt>}
                {n ? <Txt kind={on ? 'strong' : 'small'} tone={on ? 'link' : 'mutedText'} style={{ fontSize: 14, lineHeight: 20 }}>{String(n)}</Txt> : null}
              </Pressable>
            );
          })}
        </Row>
      </View>
      <Problem error={error} />
    </View>
  );
}
