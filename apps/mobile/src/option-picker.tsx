import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Button, ErrorText, styles } from "./ui";

type Option = { id: string; label: string };
export type Options = { items: Option[]; nextCursor: string | null };

export function OptionPicker({ label, empty, value, initial, onChange, load, disabled, required }: {
  label: string; empty: string; value: string; initial?: Option; onChange: (id: string) => void;
  load: (signal: AbortSignal, cursor?: string) => Promise<Options>; disabled: boolean; required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function fetchOptions(cursor?: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    try {
      const result = await load(controller.signal, cursor);
      if (!controller.signal.aborted) setOptions(previous => ({
        items: cursor ? [...(previous?.items ?? []), ...result.items] : result.items,
        nextCursor: result.nextCursor,
      }));
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load choices.");
    } finally {
      request.current = null;
    }
  }

  const selected = options?.items.find(option => option.id === value)
    ?? (initial?.id === value ? initial : undefined);
  return <View style={{ gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    <Button label={selected?.label ?? empty} secondary disabled={disabled} onPress={() => {
      setOpen(!open);
      if (!open && !options && !error) void fetchOptions();
    }} />
    {open && <View style={{ paddingLeft: 8, gap: 6 }}>
      {!required && <Button label={empty} secondary disabled={disabled} onPress={() => { onChange(""); setOpen(false); }} />}
      {options?.items.map(option => <Button key={option.id} label={option.label} secondary selected={option.id === value}
        disabled={disabled} onPress={() => { onChange(option.id); setOpen(false); }} />)}
      {options?.nextCursor && <Button label="More choices" secondary disabled={disabled}
        onPress={() => void fetchOptions(options.nextCursor ?? undefined)} />}
      {error && <><ErrorText>{error}</ErrorText><Button label="Retry choices" secondary disabled={disabled}
        onPress={() => void fetchOptions(options?.nextCursor ?? undefined)} /></>}
      {!options && !error && <Text style={styles.small}>Loading choices…</Text>}
    </View>}
  </View>;
}
