import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { useIsFocused } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import AdminPage from "../components/AdminPage";
import type { AppThemeColors } from "../constants/app-theme";
import { useAuth } from "../context/AuthContext";
import { useThemedStyles } from "../context/ThemeContext";
import { formatBroadcastTime, parseBroadcastTime, PUSH_BODY_LIMIT, PUSH_TITLE_LIMIT } from "../services/broadcastSchedule";
import { enqueueCustomerBroadcast, subscribeToCustomerBroadcasts, type CustomerBroadcast } from "../services/customerBroadcasts";

const statusLabels: Record<CustomerBroadcast["status"], string> = {
  queued: "I kø", sending: "Sender", complete: "Ferdig behandlet", failed: "Sending stoppet",
};

export default function AdminNotifications() {
  const { role } = useAuth();
  const focused = useIsFocused();
  return <AdminPage title="Kundevarsler" backTo="/login">
    {role === "admin" && focused && <BroadcastForm />}
  </AdminPage>;
}

function BroadcastForm() {
  const { styles, colors } = useThemedStyles(createStyles);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [scheduled, setScheduled] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [review, setReview] = useState<{ sendAt: Date | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState<CustomerBroadcast[]>();
  const [historyFailed, setHistoryFailed] = useState(false);
  const submitLock = useRef(false);

  useEffect(() => subscribeToCustomerBroadcasts((items) => {
    setHistory(items);
    setHistoryFailed(false);
  }, () => setHistoryFailed(true)), []);

  function prepare() {
    setError("");
    setMessage("");
    if (!title.trim() || !body.trim()) {
      setError("Skriv både tittel og melding.");
      return;
    }
    try {
      setReview({ sendAt: scheduled ? parseBroadcastTime(day, time) : null });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunne ikke lese tidspunktet.");
    }
  }

  async function confirm() {
    if (!review || submitLock.current) return;
    submitLock.current = true;
    setSaving(true);
    setError("");
    try {
      await enqueueCustomerBroadcast(title, body, review.sendAt);
      setMessage(review.sendAt ? `Varsel planlagt til ${formatBroadcastTime(review.sendAt)}.` : "Varselet er lagt i sendekø.");
      setTitle("");
      setBody("");
      setReview(null);
    } catch (error) {
      setError(error instanceof Error && !("code" in error) ? error.message : "Kunne ikke legge varselet i kø. Kontroller forbindelsen og prøv igjen.");
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  }

  return <>
    <View style={styles.card}>
      <Text style={styles.muted}>Send pushvarsler til kunder som har aktivert varsler på mobilen.</Text>
      <Text style={styles.label}>Tittel</Text>
      <TextInput style={styles.input} accessibilityLabel="Tittel" value={title} onChangeText={setTitle}
        editable={!review} maxLength={PUSH_TITLE_LIMIT} placeholder="Tittel på varselet" placeholderTextColor={colors.placeholder} />
      <Text style={styles.label}>Melding</Text>
      <TextInput style={[styles.input, styles.multiline]} accessibilityLabel="Melding" value={body} onChangeText={setBody}
        editable={!review} multiline maxLength={PUSH_BODY_LIMIT} placeholder="Skriv det kunden skal se" placeholderTextColor={colors.placeholder} />
      <Text style={styles.counter}>{body.length}/{PUSH_BODY_LIMIT}</Text>

      <View style={styles.preview}>
        <View style={styles.previewLabel}>
          <Ionicons name="notifications-outline" size={17} color={colors.primary} />
          <Text style={styles.muted}>Forhåndsvisning</Text>
        </View>
        <Text style={styles.label}>{title.trim() || "Tittel"}</Text>
        <Text style={styles.body}>{body.trim() || "Melding"}</Text>
      </View>

      <Text style={styles.label}>Sendetidspunkt</Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Sendetidspunkt">
        {[false, true].map((option) => <Pressable key={String(option)} accessibilityRole="radio"
          accessibilityState={{ checked: scheduled === option, disabled: Boolean(review) }}
          disabled={Boolean(review)} onPress={() => setScheduled(option)}
          style={[styles.option, scheduled === option && styles.selected]}>
          <Text style={styles.optionText}>{option ? "Planlegg" : "Send nå"}</Text>
        </Pressable>)}
      </View>
      <Text style={styles.muted}>Utsendingen starter ved neste automatiske sjekk etter valgt tidspunkt.</Text>
      {scheduled && <>
        <Text style={styles.muted}>Tidssone: {Intl.DateTimeFormat().resolvedOptions().timeZone || "enhetens lokale tid"}.</Text>
        <View style={styles.row}>
          <View style={styles.field}>
            <Text style={styles.label}>Dato</Text>
            <TextInput style={styles.input} accessibilityLabel="Dato" value={day} onChangeText={setDay}
              editable={!review} maxLength={10} autoCorrect={false} placeholder="DD.MM.ÅÅÅÅ" placeholderTextColor={colors.placeholder} />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Klokkeslett</Text>
            <TextInput style={styles.input} accessibilityLabel="Klokkeslett" value={time} onChangeText={setTime}
              editable={!review} maxLength={5} autoCorrect={false} placeholder="TT:MM" placeholderTextColor={colors.placeholder} />
          </View>
        </View>
      </>}

      {review ? <>
        <Text style={styles.body}>{review.sendAt
          ? `Planlegg varsel til ${formatBroadcastTime(review.sendAt)}?`
          : "Legg varselet i kø for utsending nå?"}</Text>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" disabled={saving} style={styles.option}
            onPress={() => { setReview(null); setError(""); }}>
            <Text style={styles.optionText}>Rediger</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} style={styles.primary} onPress={() => void confirm()}>
            <Text style={styles.primaryText}>{saving ? "Lagrer…" : review.sendAt ? "Bekreft planlegging" : "Bekreft sending"}</Text>
          </Pressable>
        </View>
      </> : <Pressable accessibilityRole="button" style={styles.primary} onPress={prepare}>
        <Text style={styles.primaryText}>Se over varselet</Text>
      </Pressable>}
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}
    </View>
    <Text style={styles.heading}>Siste varsler</Text>
    {historyFailed ? <Text style={styles.error}>Kunne ikke hente varselhistorikken.</Text>
      : !history ? <ActivityIndicator color={colors.primary} />
      : history.length === 0 ? <Text style={styles.muted}>Ingen varsler ennå.</Text>
      : history.map((item) => <View key={item.id} style={styles.history}>
        <Text style={styles.label}>{item.title}</Text>
        <Text style={styles.muted}>{item.body}</Text>
        <Text style={styles.muted}>{statusLabels[item.status]}{item.scheduledFor ? ` · ${formatBroadcastTime(item.scheduledFor.toDate())}` : ""}</Text>
        {(item.status === "complete" || item.status === "failed") && <Text style={styles.muted}>
          Godtatt av push-tjenesten: {item.accepted ?? 0} · Avvist: {item.rejected ?? 0}
        </Text>}
      </View>)}
  </>;
}

const createStyles = (colors: AppThemeColors) => StyleSheet.create({
  card: { padding: 16, gap: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16 },
  label: { color: colors.text, fontWeight: "700" },
  body: { color: colors.text, lineHeight: 21 },
  muted: { color: colors.textMuted, lineHeight: 20 },
  counter: { color: colors.textMuted, textAlign: "right", fontSize: 12 },
  input: { color: colors.text, backgroundColor: colors.inputBackground, borderWidth: 1, borderColor: colors.inputBorder, borderRadius: 10, minHeight: 46, padding: 10 },
  multiline: { minHeight: 96, textAlignVertical: "top" },
  preview: { backgroundColor: colors.surfaceMuted, padding: 13, borderRadius: 12, gap: 5 },
  previewLabel: { flexDirection: "row", alignItems: "center", gap: 7 },
  row: { flexDirection: "row", gap: 8 },
  field: { flex: 1, gap: 5 },
  option: { flex: 1, minHeight: 44, padding: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 10 },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionText: { color: colors.primary, fontWeight: "700", textAlign: "center" },
  primary: { flexGrow: 1, minHeight: 44, padding: 10, backgroundColor: colors.primaryFill, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  primaryText: { color: colors.onPrimary, fontWeight: "800", textAlign: "center" },
  error: { color: colors.danger, lineHeight: 20 },
  heading: { color: colors.text, fontWeight: "800", fontSize: 18, marginTop: 22, marginBottom: 10 },
  history: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 4, marginBottom: 8 },
});
