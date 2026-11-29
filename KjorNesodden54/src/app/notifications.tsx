import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, SafeAreaView, Text, View } from "react-native";
import { collection, doc, onSnapshot, updateDoc, type Timestamp } from "firebase/firestore";
import { router, useIsFocused } from "expo-router";
import { db } from "../services/firebase";
import { useAuth } from "../context/AuthContext";
import { useAppTheme } from "../context/ThemeContext";

type OrderNotice = { id: string; orderId: string; title: string; read: boolean; createdAt?: Timestamp | null };

export default function NotificationInbox() {
  const { user, role, loading } = useAuth();
  const { colors } = useAppTheme();
  const focused = useIsFocused();
  const uid = role === "customer" ? user?.uid : undefined;
  const [result, setResult] = useState<{ uid: string; items: OrderNotice[]; error?: string }>();
  useEffect(() => {
    if (!uid || !focused) return;
    return onSnapshot(collection(db, "users", uid, "notifications"), snapshot => {
      const items = snapshot.docs.map(entry => ({ ...entry.data(), id: entry.id }) as OrderNotice);
      items.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      setResult({ uid, items });
    }, error => setResult({ uid, items: [], error: error.message }));
  }, [uid, focused]);

  const current = result?.uid === uid ? result : undefined;
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
    <FlatList
      data={uid ? current?.items ?? [] : []}
      keyExtractor={item => item.id}
      contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
      ListHeaderComponent={<View style={{ gap: 14, marginBottom: 16 }}>
        <Pressable accessibilityRole="button" onPress={() => router.navigate("/my-orders")}>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>‹ Mine bestillinger</Text>
        </Pressable>
        <Text style={{ color: colors.text, fontSize: 26, fontWeight: "800" }}>Varsler</Text>
      </View>}
      ListEmptyComponent={loading || (!!uid && !current) ? <ActivityIndicator color={colors.primary} />
        : <Text style={{ color: current?.error ? colors.danger : colors.textMuted }}>
          {!uid ? "Logg inn som kunde for å se varslene dine."
            : current?.error ? `Kunne ikke hente varsler: ${current.error}` : "Ingen varsler ennå."}
        </Text>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => {
        if (!uid || typeof item.orderId !== "string") return;
        if (!item.read) void updateDoc(doc(db, "users", uid, "notifications", item.id), { read: true }).catch(() => {});
        router.push({ pathname: "/customer-order/[id]", params: { id: item.orderId, from: "notifications" } });
      }} style={{ padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginBottom: 10 }}>
        <Text style={{ color: colors.text, fontWeight: item.read ? "400" : "800" }}>{item.title}</Text>
        <Text style={{ color: colors.textMuted }}>{item.createdAt?.toDate().toLocaleString("nb-NO") ?? ""}</Text>
      </Pressable>}
    />
  </SafeAreaView>;
}
