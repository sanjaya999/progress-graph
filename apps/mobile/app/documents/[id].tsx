/**
 * A document, drawn by the website's viewer in a web view. The app has no web
 * session there, so it opens the viewer with a one-time ticket; the viewer
 * then renews its own links for that document alone.
 */
import { documentKind } from '@progress-graph/core';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import type { HighlightColor } from '@progress-graph/core';
import { ChevronLeft, Download, RotateCw } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { LoadingIndicator } from '../../src/components/LoadingIndicator';
import { ErrorBanner, IconButton, Row, T } from '../../src/components/ui';
import { DocumentChatSheet } from '../../src/features/documents/DocumentChat';
import { openDocumentElsewhere } from '../../src/features/documents/download';
import { ReaderIsland } from '../../src/features/documents/ReaderIsland';
import { api, errorMessage, getApiUrl } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { parseViewerMessage, sameAskSource, viewerCommandScript } from '../../src/lib/documentAsk';
import type { DocumentAskSource, ViewerCommand, ViewerZoom, ZoomStep } from '../../src/lib/documentAsk';
import { haptics, toast } from '../../src/lib/haptics';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../src/lib/tokens';

type LoadRequest = Parameters<NonNullable<ComponentProps<typeof WebView>['onShouldStartLoadWithRequest']>>[0];

/** `https://host:port` of a URL. React Native's URL can't report an origin. */
const originOf = (url: string) => /^https?:\/\/[^/?#]+/i.exec(url)?.[0] ?? url;

const back = () => (router.canGoBack() ? router.back() : router.replace('/documents'));

/** The cover lifts by itself after this long, so a viewer that never reports back can't hide forever. */
const COVER_TIMEOUT_MS = 20_000;

/** Clears the viewer's selection, which also dismisses Android's Copy bar over it. EPUB pages sit in an iframe. */
const CLEAR_SELECTION = `(function () {
  [window].concat(Array.from(document.querySelectorAll('iframe'), (frame) => frame.contentWindow)).forEach((view) => {
    try { view && view.getSelection() && view.getSelection().removeAllRanges(); } catch (e) {}
  });
})(); true;`;

/**
 * One loading screen from tap to first page: a page-shaped placeholder over the
 * web view until the viewer says the document is on screen, instead of a spinner,
 * then a blank page, then the viewer's own placeholders.
 */
function LoadingCover({ name }: { name: string }) {
  const { surfaces } = useTheme();
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: surfaces.canvas, padding: GUTTER, gap: SPACE.md }]}
      accessibilityLabel={`Opening ${name}`}
      accessible
    >
      <View
        style={{
          flex: 1,
          maxHeight: 560,
          borderRadius: RADIUS.md,
          backgroundColor: surfaces.sunken,
          alignItems: 'center',
          justifyContent: 'center',
          gap: SPACE.sm,
        }}
      >
        <LoadingIndicator />
        <T variant="caption" numberOfLines={1} style={{ paddingHorizontal: GUTTER }}>
          {`Opening ${name}…`}
        </T>
      </View>
    </View>
  );
}

export default function DocumentViewer() {
  const { status } = useAuth();
  const { preferences } = usePreferences();
  const { surfaces, mode } = useTheme();
  const insets = useSafeAreaInsets();
  // Read when the viewer opens, so switching the theme doesn't reload the document.
  const theme = useRef(mode);
  theme.current = mode;
  const { id, name = 'Document', mime = 'application/octet-stream' } = useLocalSearchParams<{
    id: string;
    name?: string;
    mime?: string;
  }>();
  const [viewer, setViewer] = useState<{ uri: string; origin: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  /** True once the viewer reports the document on screen (or failed to show it). */
  const [shown, setShown] = useState(false);
  /** The chat over the page. It stays mounted while closed, so reopening on the same text picks up where you left off. */
  const [ask, setAsk] = useState<{ key: number; source: DocumentAskSource; open: boolean } | null>(null);
  /** The text selected in the viewer, which the island asks about or highlights. */
  const [selection, setSelection] = useState<{ source: DocumentAskSource; canHighlight: boolean } | null>(null);
  /** The viewer's zoom; `null` until it says the document can zoom. */
  const [zoom, setZoom] = useState<ViewerZoom | null>(null);
  const web = useRef<WebView>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setViewer(null);
    setError(null);
    setShown(false);
    setSelection(null);
    setZoom(null);
    // Told up front, the viewer starts loading its renderer while it exchanges the ticket.
    const kind = documentKind(name, mime);
    (async () => {
      try {
        const [baseUrl, ticket] = await Promise.all([getApiUrl(), api.docs.ticket(id)]);
        if (!active) return;
        setViewer({
          // `nativeAsk=1` tells the viewer this app opens Ask AI natively; older installs keep its web panel.
          uri: `${baseUrl}${ticket.viewerPath}&embed=app&theme=${theme.current}&nativeAsk=1${kind ? `&kind=${kind}` : ''}`,
          origin: originOf(baseUrl),
        });
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
    })();
    return () => {
      active = false;
    };
  }, [id, name, mime, attempt]);

  useEffect(() => {
    if (!viewer || shown) return;
    const timer = setTimeout(() => setShown(true), COVER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [viewer, shown]);

  const openAsk = useCallback((source: DocumentAskSource) => {
    haptics.tap();
    setAsk((current) =>
      current && sameAskSource(current.source, source)
        ? { ...current, open: true }
        : { key: (current?.key ?? 0) + 1, source, open: true },
    );
  }, []);

  const onMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      const message = parseViewerMessage(event.nativeEvent.data);
      if (message?.type === 'shown') setShown(true);
      else if (message?.type === 'askAi') openAsk(message.source);
      else if (message?.type === 'selection') setSelection(message.source && { source: message.source, canHighlight: message.canHighlight });
      else if (message?.type === 'zoom') setZoom(message.zoom);
    },
    [openAsk],
  );

  const tellViewer = (command: ViewerCommand) => web.current?.injectJavaScript(viewerCommandScript(command));

  const askAboutSelection = () => {
    if (!selection) return;
    openAsk(selection.source);
    // The viewer then reports the selection cleared, which folds the island.
    web.current?.injectJavaScript(CLEAR_SELECTION);
  };

  const highlightSelection = (color: HighlightColor) => {
    const passage = selection?.source.passage;
    if (!passage) return;
    haptics.tap();
    tellViewer({ type: 'highlight', color, passage });
    setSelection(null);
  };

  const zoomViewer = (step: ZoomStep) => {
    haptics.select();
    tellViewer({ type: 'zoom', step });
  };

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

  // The assistant and Documents live on the server; offline mode has neither.
  if (status === 'offline') return <Redirect href="/" />;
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
            <LoadingIndicator size={32} />
          </View>
        ) : (
          <IconButton icon={Download} label="Download or open in another app" onPress={download} />
        )}
      </Row>
      <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        {error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((count) => count + 1)} />
        ) : (
          <>
            {viewer ? (
              <WebView
                ref={web}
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
                onMessage={onMessage}
                onHttpError={({ nativeEvent }) => {
                  if (nativeEvent.statusCode >= 500) setError(`The viewer failed to load (${nativeEvent.statusCode}).`);
                }}
                onError={({ nativeEvent }) => setError(nativeEvent.description || 'The viewer failed to load.')}
              />
            ) : null}
            {shown ? null : <LoadingCover name={name} />}
          </>
        )}
      </View>
      <ReaderIsland
        visible={shown && !error && !ask?.open}
        selected={selection !== null}
        canHighlight={selection?.canHighlight ?? false}
        zoom={zoom}
        bottom={insets.bottom + SPACE.sm}
        onAsk={askAboutSelection}
        onHighlight={highlightSelection}
        onZoom={zoomViewer}
      />
      {ask && id ? (
        <DocumentChatSheet
          key={ask.key}
          visible={ask.open}
          onClose={() => setAsk((current) => current && { ...current, open: false })}
          documentId={id}
          source={{ ...ask.source, documentName: ask.source.documentName ?? name }}
        />
      ) : null}
    </View>
  );
}
