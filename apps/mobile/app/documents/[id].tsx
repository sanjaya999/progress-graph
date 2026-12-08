/**
 * A document, drawn by the website's viewer in a web view. The app has no web
 * session there, so it opens the viewer with a one-time ticket; the viewer
 * then renews its own links for that document alone.
 */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Download, RotateCw } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { ErrorBanner, IconButton, Row, T } from '../../src/components/ui';
import { openDocumentElsewhere } from '../../src/features/documents/download';
import { api, errorMessage, getApiUrl } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { haptics, toast } from '../../src/lib/haptics';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, SPACE } from '../../src/lib/tokens';

type LoadRequest = Parameters<NonNullable<ComponentProps<typeof WebView>['onShouldStartLoadWithRequest']>>[0];

/** `https://host:port` of a URL. React Native's URL can't report an origin. */
const originOf = (url: string) => /^https?:\/\/[^/?#]+/i.exec(url)?.[0] ?? url;

const back = () => (router.canGoBack() ? router.back() : router.replace('/documents'));

export default function DocumentViewer() {
  const { status } = useAuth();
  const { preferences } = usePreferences();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const { id, name = 'Document', mime = 'application/octet-stream' } = useLocalSearchParams<{
    id: string;
    name?: string;
    mime?: string;
  }>();
  const [viewer, setViewer] = useState<{ uri: string; origin: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setViewer(null);
    setError(null);
    (async () => {
      try {
        const [baseUrl, ticket] = await Promise.all([getApiUrl(), api.docs.ticket(id)]);
        if (!active) return;
        setViewer({ uri: `${baseUrl}${ticket.viewerPath}&embed=app`, origin: originOf(baseUrl) });
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
    })();
    return () => {
      active = false;
    };
  }, [id, attempt]);

  // Only the viewer itself loads in the web view; any other page opens in the browser.
  const allowNavigation = useCallback(
    (request: LoadRequest) => {
      if (!viewer || request.isTopFrame === false) return true;
      const sameOrigin = request.url.startsWith(`${viewer.origin}/`) || request.url === viewer.origin;
      if (!sameOrigin && /^https?:/i.test(request.url)) void Linking.openURL(request.url).catch(() => {});
      return sameOrigin;
    },
    [viewer],
  );

  const download = async () => {
    if (!id || downloading) return;
    haptics.tap();
    setDownloading(true);
    try {
      await openDocumentElsewhere({ id, name, mime });
    } catch (failure) {
      haptics.error();
      toast(errorMessage(failure), { alert: true });
    } finally {
      setDownloading(false);
    }
  };

  if (status !== 'signedIn') return <Redirect href="/login" />;
  if (preferences.documentsEnabled !== true) return <Redirect href="/" />;

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      <Row style={{ paddingHorizontal: GUTTER - 4, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
        <IconButton icon={ChevronLeft} label="Back" plain onPress={back} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="strong" accessibilityRole="header" numberOfLines={1} style={{ fontSize: 17 }}>
            {name}
          </T>
        </View>
        <IconButton icon={RotateCw} label="Reload" onPress={() => setAttempt((count) => count + 1)} />
        {downloading ? (
          <View style={{ width: 44, alignItems: 'center' }}>
            <ActivityIndicator color={colors.ink} />
          </View>
        ) : (
          <IconButton icon={Download} label="Download or open in another app" onPress={download} />
        )}
      </Row>
      <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        {error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((count) => count + 1)} />
        ) : viewer ? (
          <WebView
            key={viewer.uri}
            source={{ uri: viewer.uri }}
            style={{ flex: 1, backgroundColor: surfaces.canvas }}
            onShouldStartLoadWithRequest={allowNavigation}
            setSupportMultipleWindows={false}
            domStorageEnabled
            javaScriptEnabled
            allowsBackForwardNavigationGestures={false}
            // The viewer has its own zoom for PDFs and slides.
            setBuiltInZoomControls={false}
            startInLoadingState
            renderLoading={() => (
              <View style={{ flex: 1, justifyContent: 'center', backgroundColor: surfaces.canvas }}>
                <ActivityIndicator color={colors.ink} />
              </View>
            )}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.statusCode >= 500) setError(`The viewer failed to load (${nativeEvent.statusCode}).`);
            }}
            onError={({ nativeEvent }) => setError(nativeEvent.description || 'The viewer failed to load.')}
          />
        ) : (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <ActivityIndicator color={colors.ink} />
          </View>
        )}
      </View>
    </View>
  );
}
