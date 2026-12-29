// Finds a stanza of the Hávamál and cites it.
import { useState } from 'react';
import { Button, CopyText, Dropdown, Field, Pressable, Row, space, Txt, View, type ToyProps } from '@toy-kit';
import { cite, stanzas, translations, type Translation } from '../havamal/cite.ts';

const SHOWN = 8;
const plain = (text: string) => text.toLowerCase().replaceAll('\u2019', "'").replace(/\s+/g, ' ');

export function HavamalToy({ post }: ToyProps) {
  const [verse, setVerse] = useState(() => 1 + Math.floor(Math.random() * stanzas.length));
  const [typed, setTyped] = useState('');
  const [translation, setTranslation] = useState<Translation>('bellows');
  const stanza = stanzas.find((s) => s.verse === verse)!;
  const text = cite(stanza, translation);
  const find = plain(typed.trim());
  const byNumber = /^\d+$/.test(find);
  const found = find.length < (byNumber ? 1 : 3) ? null
    : stanzas.filter((s) => (byNumber ? s.verse === Number(find) : plain(s[translation]).includes(find)));
  const show = (n: number) => { setVerse(n); setTyped(''); };
  const step = (by: number) => show((verse - 1 + by + stanzas.length) % stanzas.length + 1);
  return (
    <View style={{ gap: space.l }}>
      <Field label="Stanza number, or words to look for" value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} />
      {found ? (
        <View>
          {found.length ? found.slice(0, SHOWN).map((s) => (
            <Pressable key={s.verse} role="button" onPress={() => show(s.verse)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Txt tone="link" numberOfLines={1}>{`${s.verse}. ${s[translation].split('\n').find((line) => plain(line).includes(find)) ?? s[translation].split('\n')[0]}`}</Txt>
            </Pressable>
          )) : <Txt tone="mutedText">{byNumber ? `There are ${stanzas.length} stanzas.` : 'No stanza has those words in this translation.'}</Txt>}
          {found.length > SHOWN ? <Txt kind="small" tone="mutedText">{`And ${found.length - SHOWN} more. Add another word to narrow it down.`}</Txt> : null}
        </View>
      ) : null}
      <Dropdown label="Translation" value={translation} onChange={setTranslation} options={Object.entries(translations) as [Translation, string][]} />
      <Txt selectable aria-live="polite">{text}</Txt>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button icon="chevron-left" label="Previous" onPress={() => step(-1)} />
        <Button icon="chevron-right" label="Next" onPress={() => step(1)} />
        <Button icon="casino" label="Random" onPress={() => step(1 + Math.floor(Math.random() * (stanzas.length - 1)))} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }}>
        <CopyText text={text} />
        <Button kind="primary" icon="edit" label="Put it in a post" onPress={() => post(text)} />
      </Row>
    </View>
  );
}
