import { useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useDelivery } from "../context/DeliveryContext";
import { useThemedStyles } from "../context/ThemeContext";
import type { AppThemeColors } from "../constants/app-theme";
import {
  areaName, deliveryAreas, validDeliveryFee,
  type DeliveryAreaId, type DeliveryPricing, type DeliveryRouteFees,
} from "../services/deliveryPricing";
import DeliveryAreaPicker from "./DeliveryAreaPicker";
import { saveDeliveryPricing } from "../services/deliveryPricingService";

type PriceDraft = {
  revision: number;
  sameAreaFee: string;
  areaFees: Record<string, string>;
  routeFees: DeliveryRouteFees<string>;
};

function routeFeeDraft(pricing: DeliveryPricing): DeliveryRouteFees<string> {
  const draft: DeliveryRouteFees<string> = {};
  for (const pickup of deliveryAreas) {
    const fees = pricing.routeFees[pickup.id];
    if (fees) draft[pickup.id] = Object.fromEntries(Object.entries(fees).map(([id, fee]) => [id, String(fee)]));
  }
  return draft;
}

export default function DeliveryPricingEditor() {
  const delivery = useDelivery();
  const { styles, colors } = useThemedStyles(createStyles);
  const [draft, setDraft] = useState<PriceDraft | null>(null);
  const [pickup, setPickup] = useState<DeliveryAreaId>("tangen");
  const [destination, setDestination] = useState<DeliveryAreaId>("fagerstrand");
  const routeAmount = draft?.routeFees[pickup]?.[destination] ?? "";
  const updateRouteAmount = (amount: string) => setDraft((current) => current && ({
    ...current, routeFees: {
      ...current.routeFees,
      [pickup]: { ...current.routeFees[pickup], [destination]: amount },
    },
  }));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const open = () => {
    setMessage("");
    setDraft({ revision: delivery.pricing.revision, sameAreaFee: String(delivery.pricing.sameAreaFee),
      areaFees: Object.fromEntries(deliveryAreas.map((area) => [area.id, String(delivery.pricing.areaFees[area.id])])),
      routeFees: routeFeeDraft(delivery.pricing) });
  };
  const save = async () => {
    if (!draft || saving) return;
    const routeFees: DeliveryRouteFees = {};
    const amounts = [draft.sameAreaFee, ...deliveryAreas.map((area) => draft.areaFees[area.id])];
    for (const pickup of deliveryAreas) {
      const fees = draft.routeFees[pickup.id];
      if (!fees) continue;
      const entries = Object.entries(fees).filter(([, amount]) => amount.trim() !== "");
      amounts.push(...entries.map(([, amount]) => amount));
      if (entries.length) routeFees[pickup.id] = Object.fromEntries(
        entries.map(([destination, amount]) => [destination, Number(amount)])
      );
    }
    if (amounts.some((amount) => !/^\d+$/.test(amount.trim()) || !validDeliveryFee(Number(amount)))) {
      setMessage("Skriv hele kroner mellom 0 og 10 000 i alle prisfeltene."); return;
    }
    setSaving(true); setMessage("");
    try {
      const pricing: DeliveryPricing = { schemaVersion: 1, revision: draft.revision,
        sameAreaFee: Number(draft.sameAreaFee), routeFees,
        areaFees: Object.fromEntries(deliveryAreas.map((area) => [area.id, Number(draft.areaFees[area.id])])) as DeliveryPricing["areaFees"] };
      await saveDeliveryPricing(pricing, draft.revision);
      await delivery.refreshPricing();
      setDraft(null); setMessage("Leveringsprisene er lagret og oppdatert i appen.");
    } catch (error: any) {
      setMessage(error.code ? "Kunne ikke lagre prisene. Kontroller administratortilgangen og prøv igjen." : error.message);
    } finally { setSaving(false); }
  };
  return <View style={styles.card}>
    <Text style={styles.title}>Leveringspriser</Text>
    <Text style={styles.description}>{delivery.pricingLoading ? "Henter leveringspriser…" : delivery.pricingError
      ? "Administrer områdesatser og rutepriser."
      : `Fagerstrand til Fagerstrand: ${delivery.pricing.sameAreaFee} kr. Angi egne priser mellom områder under Rutepriser.`}</Text>
    {delivery.pricingError ? <>
      <Text style={styles.message}>{delivery.pricingError}</Text>
      <TouchableOpacity style={styles.secondary} onPress={delivery.reload}><Text style={styles.secondaryText}>Prøv igjen</Text></TouchableOpacity>
    </> : draft ? <>
      {!delivery.saved && <Text style={styles.description}>Standardprisene brukes frem til du lagrer første gang.</Text>}
      <Text style={styles.label}>Lokalpris i Fagerstrand (kr)</Text>
      <TextInput style={styles.input} value={draft.sameAreaFee} keyboardType="number-pad" editable={!saving}
        accessibilityLabel="Lokalpris Fagerstrand" placeholderTextColor={colors.placeholder}
        onChangeText={(sameAreaFee) => setDraft({ ...draft, sameAreaFee })} />
      {deliveryAreas.map((area) => <View key={area.id} style={styles.row}>
        <Text style={styles.area}>{area.name}</Text>
        <TextInput style={[styles.input, styles.amount]} value={draft.areaFees[area.id]}
          keyboardType="number-pad" editable={!saving} accessibilityLabel={`Områdesats ${area.name}`}
          onChangeText={(amount) => setDraft({ ...draft, areaFees: { ...draft.areaFees, [area.id]: amount } })} />
      </View>)}
      <View style={styles.routes}>
        <Text style={styles.title}>Rutepriser</Text>
        <Text style={styles.description}>Velg retning for å se eller endre prisen. Uten egen rutepris brukes den høyeste av de to områdesatsene.</Text>
        <DeliveryAreaPicker label="Henteområde" value={pickup} onChange={setPickup} disabled={saving} />
        <DeliveryAreaPicker label="Leveringsområde" value={destination} onChange={setDestination} disabled={saving} />
        {pickup === destination ? (
          <Text style={styles.description}>Levering innen samme område justeres i prisfeltene over.</Text>
        ) : (
          <View style={styles.routeInput}>
            <Text style={styles.label}>{areaName(pickup)} → {areaName(destination)}</Text>
            <TextInput style={styles.input} value={routeAmount} keyboardType="number-pad" editable={!saving}
              accessibilityLabel={`Rutepris fra ${areaName(pickup)} til ${areaName(destination)} i kroner`}
              placeholder="Bruk områdesats" placeholderTextColor={colors.placeholder}
              onChangeText={updateRouteAmount} />
            <Text style={styles.description}>Skriv beløpet i kroner. Tøm feltet for å bruke områdesatsen igjen.</Text>
          </View>
        )}
      </View>
      <Text style={styles.description}>Én leveringspris per bestilling. Ved flere restauranter brukes den høyeste ruteprisen. Fri bestilling avtales separat.</Text>
      <View style={styles.actions}>
        <TouchableOpacity style={styles.secondary} disabled={saving} onPress={() => { setDraft(null); setMessage(""); }}><Text style={styles.secondaryText}>Avbryt</Text></TouchableOpacity>
        <TouchableOpacity style={styles.primary} disabled={saving} onPress={save}><Text style={styles.primaryText}>{saving ? "Lagrer…" : "Lagre priser"}</Text></TouchableOpacity>
      </View>
    </> : <TouchableOpacity style={styles.secondary} onPress={open} disabled={delivery.pricingLoading}>
      <Text style={styles.secondaryText}>{delivery.pricingLoading ? "Henter priser…" : "Endre leveringspriser"}</Text>
    </TouchableOpacity>}
    {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
  </View>;
}
const createStyles = (colors: AppThemeColors) => StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 18, marginBottom: 20 },
  title: { color: colors.text, fontSize: 20, fontWeight: "800", marginBottom: 8 },
  description: { color: colors.textMuted, lineHeight: 21, marginBottom: 12 },
  label: { color: colors.text, fontWeight: "700", marginBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10 },
  area: { flex: 1, color: colors.text, fontWeight: "600" },
  input: { minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.inputBorder,
    borderRadius: 10, backgroundColor: colors.inputBackground, color: colors.text, fontSize: 16 },
  amount: { width: 96, textAlign: "right" }, actions: { flexDirection: "row", gap: 10, marginTop: 12 },
  secondary: { minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 16,
    paddingVertical: 10, borderWidth: 1, borderColor: colors.primaryBorder, borderRadius: 10 },
  secondaryText: { color: colors.primary, fontWeight: "700" },
  primary: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, backgroundColor: colors.primaryFill, borderRadius: 10 },
  primaryText: { color: colors.onPrimary, fontWeight: "700" },
  routes: { marginTop: 20, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.border },
  routeInput: { gap: 5 },
  message: { color: colors.text, lineHeight: 21, marginTop: 12 },
});
