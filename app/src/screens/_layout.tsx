import { Link, Stack, usePathname, type Href } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import pack from '@site-pack';
import { SessionProvider, useMe, useSession } from '../lib/session.tsx';
import { look, switcher, useDark, type Mode } from '../lib/look.ts';
import { t, words } from '../lib/text.ts';
import { Banned, Join, Offline, Welcome } from '../ui/entry.tsx';
import { Dropdown, Icon, Loading, Row, space, Txt, useColors, useWide, type IconName } from '../ui/kit.tsx';

export default function Root() {
  return (
    <SafeAreaProvider>
      <Head><title>{pack.identity.name}</title></Head>
      <StatusBar style="auto" />
      <ThemeBar />
      <SessionProvider><Gate /></SessionProvider>
    </SafeAreaProvider>
  );
}

/** Test builds only: flips between themes without rebuilding. */
function ThemeBar() {
  const c = useColors();
  const dark = useDark();
  // Menus and scrollbars belong to the browser, so it needs telling too.
  useEffect(() => { if (Platform.OS === 'web') document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; }, [dark]);
  if (!switcher) return null;
  const { themes, theme, mode, pick } = switcher;
  return (
    <View role="region" aria-label={t('test_theme')} style={{ backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: space.m, paddingVertical: space.s }}>
      <Row gap={space.m} style={{ flexWrap: 'wrap' }}>
        <Dropdown label={t('test_theme')} value={theme} onChange={(v) => pick('theme', v)} options={themes} />
        <Dropdown label={t('test_mode')} hideLabel value={mode} onChange={(v: Mode) => pick('mode', v)} options={[['auto', t('mode_auto')], ['light', t('mode_light')], ['dark', t('mode_dark')]]} />
      </Row>
    </View>
  );
}

function Gate() {
  const { session } = useSession();
  const c = useColors();
  const screen = {
    loading: () => <Loading />, signed_out: () => <Welcome />, needs_account: () => <Join />, offline: () => <Offline />,
    banned: () => <Banned />, ready: () => <Shell />,
  }[session.state];
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>{screen()}</SafeAreaView>;
}

function Shell() {
  const wide = useWide();
  const c = useColors();
  const me = useMe();
  const path = usePathname();
  const { quietRefresh } = useSession();
  useEffect(() => { quietRefresh(); }, [path, quietRefresh]);
  const { features } = pack.settings;
  const items: { href: Href; label: string; icon: IconName; count?: number }[] = [
    { href: '/', label: words.feed, icon: 'home' }, { href: '/search', label: t('nav_search'), icon: 'search' },
    ...(features.groups ? [{ href: '/groups' as const, label: words.groups, icon: 'groups' as const }] : []),
    ...(features.circles ? [{ href: '/circles' as const, label: words.circles, icon: 'local-fire-department' as const, count: me.waiting.groupInvites }] : []),
    { href: '/you', label: t('nav_you'), icon: 'person', count: me.waiting.friendRequests },
  ];
  const nav = (
    <View role="navigation" style={wide ? { width: 240, padding: space.l, gap: space.xs, backgroundColor: c.nav } : { flexDirection: 'row', backgroundColor: c.nav }}>
      {wide ? <Txt kind="heading" tone="onNav" style={{ padding: space.m, paddingBottom: space.l }}>{pack.identity.name}</Txt> : null}
      {items.map(({ href, label, icon, count }) => {
        const on = path === href || (href === '/you' && path === '/settings');
        const tone = on ? 'onNav' : 'navMuted';
        return (
          <Link key={label} href={href} asChild>
            <Pressable role="link" aria-label={count ? `${label} (${count})` : label} {...({ 'aria-current': on ? 'page' : undefined } as object)} style={wide
              ? { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, paddingHorizontal: space.m, borderRadius: look.cornerRadius, backgroundColor: on ? c.navActive : 'transparent' }
              : { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 58, gap: 2, backgroundColor: on ? c.navActive : 'transparent' }}>
              <View><Icon name={icon} tone={tone} />{count ? <Badge n={count} /> : null}</View>
              <Txt kind={wide ? 'strong' : 'small'} tone={tone} numberOfLines={1} style={wide ? {} : { fontSize: 13, lineHeight: 16 }}>{label}</Txt>
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
      {wide ? nav : null}
      <View role="main" style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: c.background } }}>
          {/* One copy of each tab, however often it's tapped. */}
          {['index', 'search', 'groups', 'circles', 'you', 'settings'].map((name) => <Stack.Screen key={name} name={name} dangerouslySingular />)}
        </Stack>
      </View>
      {wide ? null : nav}
    </View>
  );
}
const Badge = ({ n }: { n: number }) => (
  <View style={{ position: 'absolute', top: -6, left: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: useColors().primary }}>
    <Txt kind="strong" tone="onPrimary" style={{ fontSize: 12, lineHeight: 16 }}>{n > 9 ? '9+' : String(n)}</Txt>
  </View>
);
