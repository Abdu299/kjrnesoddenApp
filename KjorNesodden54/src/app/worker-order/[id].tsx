import { CancelOrderForm, OrderCancellation } from "../../components/OrderCancellation";
import { cancelCustomerRequest } from "../../services/adminRequestService";
import { useEffect, useState } from "react";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Alert, Pressable, SafeAreaView, Text, View } from "react-native";
import { doc, onSnapshot } from "firebase/firestore";
import FeePanel from "../../components/FeePanel";
import KeyboardScrollView from "../../components/KeyboardScrollView";
import { WorkerOrderDetails } from "../../components/WorkerOrderDetails";
import { useAuth } from "../../context/AuthContext";
import { useAppTheme } from "../../context/ThemeContext";
import { ORDER_STAGE_LABELS } from "../../services/customerOrders";
import { db } from "../../services/firebase";
import { advanceDelivery, getWorkerStatusOptions, isActiveWorkerOrder, takeOrder, workerDeliveryFeeBlocked, workerStageNeedsFee, type WorkerOrder } from "../../services/workerService";

export default function WorkerOrderPage() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const { user, role } = useAuth();
  const { colors } = useAppTheme();
  const focused = useIsFocused();
  const [result, setResult] = useState<{ id: string; uid: string; order?: WorkerOrder; error?: string }>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (role !== "worker" || !user || !id || !focused) return;
    return onSnapshot(doc(db, "orderGroups", id), snapshot => {
      setResult({
        id, uid: user.uid,
        order: snapshot.exists() ? { ...snapshot.data(), id } as WorkerOrder : undefined,
      });
    }, () => setResult({ id, uid: user.uid, error: "Du har ikke lenger tilgang til dette oppdraget." }));
  }, [id, user?.uid, role, focused]);

  if (!user || role !== "worker" || !focused) return null;
  const current = result?.id === id && result?.uid === user.uid ? result : undefined;
  const order = current?.order;
  const ownsOrder = order?.assignedWorkerId === user.uid;
  const active = !!order && ownsOrder && isActiveWorkerOrder(order);
  const available = order?.assignmentStatus === "available" && !["cancelled", "delivered"].includes(order.status);
  const blocked = !!order && workerDeliveryFeeBlocked(order);
  const statusOptions = active ? getWorkerStatusOptions(order.status).filter(stage => stage !== "delivered") : [];
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); }
    catch (e) { Alert.alert("Kunne ikke oppdatere oppdraget", e instanceof Error ? e.message : "Prøv igjen."); }
    finally { setBusy(false); }
  };
  const button = (label: string, onPress: () => void, disabled = false) =>
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ backgroundColor: colors.primaryFill, borderRadius: 12, padding: 15, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ color: colors.onPrimary, textAlign: "center", fontWeight: "800" }}>{busy ? "Oppdaterer …" : label}</Text>
    </Pressable>;

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
    <KeyboardScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 14 }}>
      <Pressable accessibilityRole="button" onPress={() => router.navigate(from === "home" ? "/" : from === "history" ? "/worker-history" : "/worker-orders")} style={{ paddingVertical: 8 }}>
        <Text style={{ color: colors.primary, fontWeight: "700" }}>‹ Tilbake</Text>
      </Pressable>
      {!current && <ActivityIndicator color={colors.primary} />}
      {current && (!order || (!ownsOrder && !available)) && <Text style={{ color: colors.textSecondary }}>{current.error ?? "Oppdraget er ikke lenger tilgjengelig."}</Text>}
      {order && (ownsOrder || available) && <>
        <View style={{ gap: 5 }}>
          <Text style={{ color: colors.textMuted }}>Oppdrag #{order.id.slice(-6)}</Text>
          <Text style={{ color: colors.text, fontSize: 28, fontWeight: "800" }}>{order.customerName || "Levering"}</Text>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>{ORDER_STAGE_LABELS[order.status]}</Text>
          {order.completedAt && <Text style={{ color: colors.textMuted }}>Levert {order.completedAt.toDate().toLocaleString("nb-NO")}</Text>}
        </View>
        {available && button("Ta oppdrag", () => void run(() => takeOrder(order.id)), busy)}
        {active && statusOptions.length > 0 && <View style={{ gap: 8 }}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>Oppdater status</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {statusOptions.map(stage => {
              const disabled = busy || (blocked && workerStageNeedsFee(stage));
              return <Pressable key={stage} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
                onPress={() => void run(() => advanceDelivery(order.id, stage))}
                style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.primarySoft, opacity: disabled ? 0.5 : 1 }}>
                <Text style={{ color: colors.primary, fontWeight: "700" }}>{ORDER_STAGE_LABELS[stage]}</Text>
              </Pressable>;
            })}
          </View>
        </View>}
        {active && button("Ferdig", () => void run(async () => {
          await advanceDelivery(order.id, "delivered");
          router.navigate("/");
        }), busy || blocked)}
        <OrderCancellation order={order} />
        {active && blocked && <Text style={{ color: colors.danger }}>Avklar leveringsprisen før du kan velge Hentet, På vei eller Ferdig.</Text>}
        <WorkerOrderDetails key={order.id} order={order} canCall={active} showEstimate={active || available} />
        {active && <FeePanel orderId={order.id} fee={order.deliveryFee} proposal={order.feeProposal}
          canPropose={!["picked_up", "on_the_way"].includes(order.status)} isCustomer={false} />}
        {active && <CancelOrderForm busy={busy} onCancel={reason => run(async () => {
          await cancelCustomerRequest(order.id, reason, "worker");
          router.navigate("/");
        })} />}
      </>}
    </KeyboardScrollView>
  </SafeAreaView>;
}
