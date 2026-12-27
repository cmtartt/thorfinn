import { useEffect, useState } from 'react';
import { View } from 'react-native';
import pack from '@site-pack';
import { api, type Group, type Page, type Person } from '../lib/api.ts';
import { t, words } from '../lib/text.ts';
import { Field, Loading, Problem, Rule, Screen, Txt } from '../ui/kit.tsx';
import { GroupRow } from '../ui/lists.tsx';
import { PersonRow } from '../ui/people.tsx';

export default function Search() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ people: Person[]; groups: Group[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const wanted = query.trim().replace(/^@/, '').slice(0, 60);
  const { features } = pack.settings;
  useEffect(() => {
    setFound(null); setError(null);
    if (!wanted) return;
    let current = true;
    const timer = setTimeout(async () => {
      const q = encodeURIComponent(wanted);
      try {
        const [people, groups] = await Promise.all([
          api<Page<Person>>('GET', `/users?query=${q}`), features.groups || features.circles ? api<Page<Group>>('GET', `/groups?query=${q}`) : { items: [], next: null },
        ]);
        if (current) setFound({ people: people.items, groups: groups.items });
      } catch (e) { if (current) setError(e); }
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [wanted, features.groups, features.circles]);
  const sections: [string, Group[]][] = [[words.groups, found?.groups.filter((g) => g.kind === 'group') ?? []], [words.circles, found?.groups.filter((g) => g.kind === 'circle') ?? []]];
  return (
    <Screen>
      <Txt kind="title">{t('nav_search')}</Txt>
      <Field label={t('search_label')} hint={t('search_hint')} value={query} onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} />
      <Problem error={error} />
      {wanted && !found && !error ? <Loading /> : null}
      {found && !found.people.length && !found.groups.length ? <Txt tone="mutedText" aria-live="polite">{t('search_none')}</Txt> : null}
      {found?.people.length ? <View><Txt kind="heading">{t('search_people')}</Txt>{found.people.map((p) => <View key={p.id}><PersonRow person={p} /><Rule /></View>)}</View> : null}
      {sections.map(([title, groups]) => groups.length ? <View key={title}><Txt kind="heading">{title}</Txt>{groups.map((g) => <View key={g.id}><GroupRow group={g} /><Rule /></View>)}</View> : null)}
    </Screen>
  );
}
