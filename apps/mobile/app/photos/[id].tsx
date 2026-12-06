import { Directory } from "expo-file-system";
import { Image } from "expo-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { User } from "firebase/auth";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { maxPhotoBytes, type AlbumPhoto } from "../../../../src/lib/photos";
import { apiOrigin, TripApiError, tripApi, tripApiResponse, type Trip } from "../../src/api";
import { PhotoUpload } from "../../src/photo-upload";
import { useSession } from "../../src/session";
import { Button, ErrorText, Icon, Screen, editorSheet, palette, styles, tripDateRange } from "../../src/ui";

const photoExtensions: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

type Page = { items: AlbumPhoto[]; nextCursor: string | null };

function ViewerImage({ uri, user, caption, onToken }: {
  uri: string; user: User; caption?: string; onToken: (token: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [credential, setCredential] = useState<{ token: string; attempt: number }>();
  const [error, setError] = useState("");

  useEffect(() => {
    let canceled = false;
    void user.getIdToken(attempt === 1).then(token => {
      if (canceled) return;
      setCredential({ token, attempt });
      onToken(token);
    }).catch(() => {
      if (!canceled) setError("Could not refresh photo access. Close the viewer and try again.");
    });
    return () => { canceled = true; };
  }, [attempt, onToken, user]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (credential?.attempt !== attempt) return <Text style={styles.small}>Loading photo…</Text>;
  return <Image key={attempt} source={{ uri, headers: { Authorization: `Bearer ${credential.token}` } }}
    contentFit="contain" cachePolicy="none"
    style={{ width: "100%", aspectRatio: 1, backgroundColor: palette.oat, borderRadius: 10 }}
    accessibilityLabel={caption ?? "Trip photo"} onError={() => {
      if (attempt === 0) setAttempt(1);
      else setError("Could not display this photo. Close the viewer and try again.");
    }} />;
}

export default function Photos() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const root = `/api/trips/${encodeURIComponent(id ?? "")}`;
  const [trip, setTrip] = useState<Trip>();
  const [page, setPage] = useState<Page>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(true);
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [current, setCurrent] = useState<string>();
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [viewerMessage, setViewerMessage] = useState("");
  const [viewerError, setViewerError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const deletePending = useRef(false);
  const downloadRequest = useRef<AbortController | null>(null);

  const load = useCallback(async (cursor?: string) => {
    if (!user || !id) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const [result, details] = await Promise.all([
        tripApi<Page>(user, `${root}/photos${query}`, { signal: controller.signal }),
        cursor ? undefined : tripApi<Trip>(user, root, { signal: controller.signal }),
      ]);
      const currentToken = await user.getIdToken();
      if (controller.signal.aborted) return;
      if (details) setTrip(details);
      setToken(currentToken);
      setPage(previous => cursor && previous
        ? { ...result, items: [...previous.items, ...result.items.filter(item => !previous.items.some(row => row.id === item.id))] }
        : result);
    } catch (reason) {
      if (!controller.signal.aborted) {
        if (reason instanceof TripApiError && [401, 403, 404].includes(reason.status)) {
          setPage(undefined);
          setTrip(undefined);
          setToken("");
          setCurrent(undefined);
          setUploading(false);
        }
        setError(reason instanceof Error ? reason.message : "Could not load the album.");
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }, [id, root, user]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
      downloadRequest.current?.abort();
    };
  }, [load]));

  function view(photo?: AlbumPhoto) {
    if (downloadRequest.current || deletePending.current) return;
    setViewerMessage("");
    setViewerError("");
    setCurrent(photo?.id);
  }

  async function download(photo: AlbumPhoto) {
    if (!user || downloadRequest.current || deletePending.current) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    setDownloading(true);
    setViewerError("");
    setViewerMessage("");
    let file: { delete(): void } | undefined;
    try {
      const directory = await Directory.pickDirectoryAsync();
      if (controller.signal.aborted) return;
      const response = await tripApiResponse(user, `${root}/photos/${encodeURIComponent(photo.id)}/content`, {
        signal: controller.signal,
      });
      const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
      const extension = Object.hasOwn(photoExtensions, mime) ? photoExtensions[mime] : undefined;
      if (!extension || Number(response.headers.get("content-length")) > maxPhotoBytes) {
        throw new Error("The server did not return a supported photo.");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (controller.signal.aborted) return;
      if (!bytes.length || bytes.length > maxPhotoBytes) throw new Error("The server did not return a supported photo.");
      const destination = directory.createFile(`tripnest-${photo.id}-${Date.now()}.${extension}`, mime);
      file = destination;
      destination.write(bytes);
      setViewerMessage("Photo saved to the selected folder.");
    } catch (reason) {
      if (file) {
        try { file.delete(); } catch { /* The selected folder may no longer be writable. */ }
      }
      if (!controller.signal.aborted && (reason as { code?: string } | null)?.code !== "ERR_PICKER_CANCELLED") {
        setViewerError(reason instanceof TripApiError ? reason.message : "Could not save the photo. Try again.");
      }
    } finally {
      downloadRequest.current = null;
      setDownloading(false);
    }
  }

  function remove(photo: AlbumPhoto) {
    if (!user || deletePending.current || downloadRequest.current) return;
    Alert.alert("Delete photo?", "This removes the photo from the shared album.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        if (deletePending.current || downloadRequest.current) return;
        deletePending.current = true;
        setRemoving(true);
        setViewerError("");
        void tripApi<void>(user, `${root}/photos/${photo.id}`, { method: "DELETE" })
          .then(() => {
            setPage(previous => previous && { ...previous, items: previous.items.filter(item => item.id !== photo.id) });
            setCurrent(undefined);
            setNotice("Photo deleted.");
          })
          .catch(reason => setViewerError(reason instanceof Error ? reason.message : "Could not delete the photo."))
          .finally(() => { deletePending.current = false; setRemoving(false); });
      } },
    ]);
  }

  const photos = page?.items ?? [];
  const index = photos.findIndex(photo => photo.id === current);
  const selected = index >= 0 ? photos[index] : undefined;
  const photoUri = (photo: AlbumPhoto) => `${apiOrigin()}${root}/photos/${encodeURIComponent(photo.id)}/content`;
  const thumbnailSource = (photo: AlbumPhoto) => token ? {
    uri: `${photoUri(photo)}?size=thumbnail`,
    headers: { Authorization: `Bearer ${token}` },
  } : undefined;

  return <Screen warm scroll={false} account={user?.displayName} back={() => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/trip/[id]", params: { id } });
  }}>
    <FlatList
      data={photos}
      keyExtractor={photo => photo.id}
      numColumns={3}
      initialNumToRender={4}
      maxToRenderPerBatch={3}
      windowSize={5}
      contentContainerStyle={styles.content}
      columnWrapperStyle={{ gap: 9 }}
      ListHeaderComponent={<View style={{ gap: 16 }}>
        {trip && <View>
          <Text style={styles.heading}>{trip.name}</Text>
          <Text style={styles.small}>{trip.destination} · {tripDateRange(trip.startDate, trip.endDate)}</Text>
        </View>}
        <View style={styles.row}><Icon name="photo-library" /><Text accessibilityRole="header" style={styles.title}>Photos</Text></View>
        <View style={[styles.card, styles.row]}><Icon name="lock-outline" />
          <Text style={[styles.small, { flex: 1 }]}>Only current trip members can see this album.</Text>
        </View>
        {trip && <Button label="Upload photos" icon="photo-camera" onPress={() => { setNotice(""); setUploading(true); }} />}
        {notice ? <Text accessibilityLiveRegion="polite" style={styles.small}>{notice}</Text> : null}
        {error ? <><ErrorText>{error}</ErrorText><Button label="Retry" secondary onPress={() => void load()} /></> : null}
        {busy && <Text style={styles.body}>Loading photos…</Text>}
      </View>}
      ListEmptyComponent={page && !busy ? <View style={styles.card}><Text style={styles.body}>No photos yet.</Text></View> : null}
      ListFooterComponent={page?.nextCursor ? <Button label="More photos" secondary disabled={busy}
        onPress={() => void load(page.nextCursor ?? undefined)} /> : null}
      renderItem={({ item: photo, index: position }) => <Pressable accessibilityRole="button"
        accessibilityLabel={photo.caption || `Open photo ${position + 1}`} onPress={() => view(photo)}
        style={{ width: "31%", aspectRatio: 1, borderRadius: 10, overflow: "hidden", backgroundColor: palette.edge }}>
        <Image source={thumbnailSource(photo)} contentFit="cover" cachePolicy="none" recyclingKey={photo.id}
          style={{ width: "100%", height: "100%" }} />
      </Pressable>}
    />
    {uploading && trip && user && <PhotoUpload user={user} tripId={trip.id} name={trip.name}
      onClose={() => setUploading(false)} onPublish={() => void load()} />}
    {selected && user && <Modal visible transparent animationType="slide" onRequestClose={() => { if (!removing && !downloading) view(); }}>
      <View style={editorSheet.backdrop}><View style={editorSheet.panel} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={editorSheet.content}>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Text accessibilityRole="header" style={styles.label}>Photo {index + 1} of {photos.length}{page?.nextCursor ? "+" : ""}</Text>
            <Button label="Close" plain disabled={removing || downloading} onPress={() => view()} />
          </View>
          <ViewerImage key={`${user.uid}:${selected.id}`} uri={photoUri(selected)}
            user={user} caption={selected.caption} onToken={setToken} />
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Button label="Previous" icon="chevron-left" secondary disabled={index === 0 || removing || downloading} onPress={() => view(photos[index - 1])} />
            <Button label="Next photo" icon="chevron-right" secondary disabled={index >= photos.length - 1 || removing || downloading} onPress={() => view(photos[index + 1])} />
          </View>
          {index === photos.length - 1 && page?.nextCursor && <Button label="Load more photos" secondary disabled={busy || removing || downloading}
            onPress={() => void load(page.nextCursor ?? undefined)} />}
          {selected.caption ? <Text style={styles.heading}>{selected.caption}</Text> : null}
          <Text style={styles.small}>Uploaded by {selected.uploader} · {new Date(selected.createdAt).toLocaleDateString("en-GB")}</Text>
          <Button label={downloading ? "Saving photo…" : "Download"} icon="file-download" secondary
            disabled={downloading || removing} onPress={() => void download(selected)} />
          {viewerMessage ? <Text accessibilityLiveRegion="polite" style={styles.small}>{viewerMessage}</Text> : null}
          {viewerError ? <ErrorText>{viewerError}</ErrorText> : null}
          {selected.canDelete && <View style={{ borderTopColor: palette.edge, borderTopWidth: 1, paddingTop: 6 }}>
            <Button label="Delete photo" icon="delete-outline" plain disabled={removing || downloading} onPress={() => remove(selected)} />
          </View>}
        </ScrollView>
      </View></View>
    </Modal>}
  </Screen>;
}
