import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { ComponentProps, ReactNode } from "react";

export const palette = {
  oat: "#FBF7F0", paper: "#FFFFFF", surface: "#FFF8F6", plum: "#311328", header: "#49283E",
  ink: "#28211E", muted: "#685A55", edge: "#E8DFD1", pink: "#FCEAE5", field: "#FFF1ED", red: "#8C2F24",
};

export function Icon({ name, color = palette.header, size = 20 }: {
  name: ComponentProps<typeof MaterialIcons>["name"]; color?: string; size?: number;
}) {
  return <MaterialIcons name={name} size={size} color={color} accessible={false} />;
}

export function Screen({ children, account, warm, back, backDisabled, scroll = true }: {
  children: ReactNode; account?: string | null; warm?: boolean; back?: () => void; backDisabled?: boolean; scroll?: boolean;
}) {
  const { bottom } = useSafeAreaInsets();
  const initials = account?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
  const backgroundColor = warm ? palette.oat : palette.surface;
  return <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
    <StatusBar barStyle="light-content" />
    <View style={styles.topBar}>
      <View style={[styles.row, styles.brandGroup]}>
        {back && <Pressable accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{ disabled: Boolean(backDisabled) }}
          disabled={backDisabled} onPress={back} style={[styles.topBack, backDisabled && styles.disabled]}>
          <Icon name="arrow-back" color="#FFFDF9" />
        </Pressable>}
        <View style={styles.mark}><Icon name="luggage" color="#FFFDF9" /></View>
        <Text numberOfLines={1} style={styles.brand}>Tripnest</Text>
      </View>
      {initials && <View style={[styles.row, styles.accountGroup]}>
        <Text style={styles.account} numberOfLines={1} ellipsizeMode="tail">{account}</Text>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initials}</Text></View>
      </View>}
    </View>
    {scroll ? <ScrollView style={{ backgroundColor }} contentContainerStyle={[styles.content, { paddingBottom: 20 + bottom }]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView> : <View style={{ flex: 1, backgroundColor, paddingBottom: bottom }}>{children}</View>}
  </SafeAreaView>;
}

export function Button({ label, onPress, disabled, secondary, selected, icon, plain }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; selected?: boolean;
  icon?: ComponentProps<typeof MaterialIcons>["name"]; plain?: boolean;
}) {
  const light = secondary || plain;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled), selected }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, plain && styles.plain, selected && styles.selected, (disabled || pressed) && styles.disabled]}>
    {icon && <Icon name={icon} color={light ? palette.plum : "#FFFFFF"} size={18} />}
    <Text style={[styles.buttonText, light && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

export function Loading() {
  return <Screen><ActivityIndicator accessibilityLabel="Loading" color={palette.plum} /></Screen>;
}

export function ErrorText({ children }: { children: string }) {
  return <Text accessibilityRole="alert" style={styles.error}>{children}</Text>;
}

const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function tripDateRange(start: string, end: string) {
  const first = shortDate.format(new Date(start));
  return start === end ? first : `${first} – ${shortDate.format(new Date(end))}`;
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.header },
  topBar: { minHeight: 56, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  topBack: { marginLeft: -10, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 9 },
  brandGroup: { flexShrink: 0 },
  accountGroup: { flexShrink: 1, minWidth: 0, justifyContent: "flex-end", marginLeft: 8 },
  mark: { width: 32, height: 32, backgroundColor: "#FFFFFF26", borderRadius: 9, alignItems: "center", justifyContent: "center" },
  avatar: { flexShrink: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: "#FFFFFF30", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#FFFDF9", fontSize: 12, fontFamily: "NunitoBold" },
  account: { flexShrink: 1, color: "#FFFDF9", maxWidth: 88, fontSize: 12, fontFamily: "NunitoBold" },
  content: { padding: 20, gap: 16, flexGrow: 1, width: "100%", maxWidth: 520, alignSelf: "center" },
  brand: { color: "#FFFDF9", fontSize: 20, minWidth: 88, flexShrink: 0, paddingEnd: 4, fontFamily: "NunitoBold" },
  title: { color: palette.plum, fontSize: 28, lineHeight: 34, fontFamily: "NunitoBold" },
  heading: { color: palette.ink, fontSize: 20, lineHeight: 25, fontFamily: "NunitoBold" },
  body: { color: palette.muted, fontSize: 15, lineHeight: 22, fontFamily: "DMSans" },
  small: { color: palette.muted, fontSize: 13, lineHeight: 18, fontFamily: "DMSans" },
  card: { backgroundColor: palette.paper, borderColor: palette.edge, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  hero: { width: "100%", aspectRatio: 16 / 9, borderRadius: 12, backgroundColor: palette.edge },
  button: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", gap: 8,
    alignItems: "center", justifyContent: "center", backgroundColor: palette.plum, borderRadius: 12 },
  buttonText: { color: "white", fontFamily: "NunitoBold", fontSize: 15, textAlign: "center" },
  secondary: { backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.edge },
  plain: { backgroundColor: "transparent", alignSelf: "flex-start", paddingHorizontal: 0 },
  secondaryText: { color: palette.plum },
  selected: { borderColor: palette.plum, backgroundColor: palette.pink },
  disabled: { opacity: 0.55 },
  error: { color: palette.red, fontSize: 14, fontFamily: "DMSans" },
  input: { minHeight: 48, borderColor: palette.edge, borderWidth: 1, paddingHorizontal: 12, borderRadius: 11,
    color: palette.ink, backgroundColor: palette.field, fontFamily: "DMSans", fontSize: 15 },
  label: { color: palette.ink, fontFamily: "NunitoBold", fontSize: 14 },
  badge: { alignSelf: "flex-start", backgroundColor: palette.pink, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 14 },
  badgeText: { color: palette.plum, fontFamily: "NunitoBold", fontSize: 12 },
});

export const editorSheet = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#31132870" },
  panel: { maxHeight: "88%", backgroundColor: palette.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 20, gap: 13 },
  actions: { flexDirection: "row", gap: 10, padding: 20, borderTopWidth: 1, borderTopColor: palette.edge },
});
