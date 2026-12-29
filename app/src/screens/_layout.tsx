import { Link, Stack, usePathname, type Href } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import pack from '@site-pack';
import { SessionProvider, useMe, useSession } from '../lib/session.tsx';
import { goHome } from '../lib/data.ts';
import { AppearanceProvider } from '../lib/look.tsx';
import { t, words } from '../lib/text.ts';
import { Banned, Join, Offline, PrivacyChanged, Welcome } from '../ui/entry.tsx';
import { Icon, Loading, Logo, space, Txt, useColors, useRadius, useWide, type IconName } from '../ui/kit.tsx';

export default function Root() {
  return (
    <SafeAreaProvider>
      <Head><title>{pack.identity.name}</title>{pack.art.tabIcon ? <link rel="icon" href={`/art/${pack.art.tabIcon.file}`} /> : null}</Head>
      <StatusBar style="auto" />
      <AppearanceProvider><SessionProvider><Gate /></SessionProvider></AppearanceProvider>
    </SafeAreaProvider>
  );
}

function Gate() {
  const { session } = useSession();
  const c = useColors();
  const screen = {
    loading: () => <Loading />, signed_out: () => <Welcome />, needs_account: () => <Join />, offline: () => <Offline />,
    banned: () => <Banned />, privacy: () => <PrivacyChanged />, ready: () => <Shell />,
  }[session.state];
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>{screen()}</SafeAreaView>;
}

function Shell() {
  const wide = useWide();
  const c = useColors();
  const radius = useRadius();
  const me = useMe();
  const path = usePathname();
  const { quietRefresh } = useSession();
  useEffect(() => { quietRefresh(); }, [path, quietRefresh]);
  const { features } = pack.settings;
  const items: { href: Href; label: string; icon: IconName; count?: number }[] = [
    { href: '/', label: words.feed, icon: 'home' }, { href: '/search', label: t('nav_search'), icon: 'search' },
    ...(features.groups ? [{ href: '/groups' as const, label: words.groups, icon: 'groups' as const }] : []),
    ...(features.circles ? [{ href: '/circles' as const, label: words.circles, icon: 'local-fire-department' as const, count: me.waiting.groupInvites }] : []),
    // A phone's menu has no room for one more, so there staff find it on their You page.
    { href: '/you', label: t('nav_you'), icon: 'person', count: me.waiting.friendRequests + (wide ? 0 : me.waiting.reports) },
    { href: '/settings', label: t('nav_settings'), icon: 'settings' },
    ...(wide && me.role !== 'member' ? [{ href: '/moderate' as const, label: t('nav_moderate'), icon: 'gavel' as const, count: me.waiting.reports }] : []),
  ];
  const nav = (
    <View role="navigation" style={wide ? { width: 240, padding: space.l, gap: space.xs, backgroundColor: c.nav } : { flexDirection: 'row', backgroundColor: c.nav }}>
      {wide ? <Logo size={56} /> : null}
      {wide ? <Txt kind="heading" tone="onNav" style={{ padding: space.m, paddingBottom: space.l }}>{pack.identity.name}</Txt> : null}
      {items.map(({ href, label, icon, count }) => {
        const on = path === href || (href === '/moderate' && path.startsWith('/moderate/'));
        const tone = on ? 'onNav' : 'navMuted';
        return (
          <Link key={label} href={href} asChild {...(href === '/' ? { onPress: goHome } : {})}>
            <Pressable role="link" aria-label={count ? `${label} (${count})` : label} {...({ 'aria-current': on ? 'page' : undefined } as object)} style={wide
              ? { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, paddingHorizontal: space.m, borderRadius: radius, backgroundColor: on ? c.navActive : 'transparent' }
              : { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 58, gap: 2, backgroundColor: on ? c.navActive : 'transparent' }}>
              <View><Icon name={icon} tone={tone} />{count ? <Badge n={count} /> : null}</View>
              <Txt kind={wide ? 'strong' : 'small'} tone={tone} numberOfLines={1} maxScale={wide ? 9 : 1} style={wide ? {} : { fontSize: 12, lineHeight: 16 }}>{label}</Txt>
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
  <View style={{ position: 'absolute', top: -6, left: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: useColors().onNav }}>
    <Txt kind="strong" tone="nav" maxScale={1} style={{ fontSize: 12, lineHeight: 16 }}>{n > 9 ? '9+' : String(n)}</Txt>
  </View>
);
