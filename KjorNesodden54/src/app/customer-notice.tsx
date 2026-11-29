import { router, useLocalSearchParams } from "expo-router";
import { Pressable, SafeAreaView, ScrollView, Text, View } from "react-native";
import { useAuth } from "../context/AuthContext";
import { useAppTheme } from "../context/ThemeContext";
import { PUSH_BODY_LIMIT, PUSH_TITLE_LIMIT } from "../services/broadcastSchedule";

export default function CustomerNotice() {
  const { title, body } = useLocalSearchParams<{ title?: string; body?: string }>();
  const { role } = useAuth();
  const { colors } = useAppTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
    <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
      <Pressable accessibilityRole="button" onPress={() => router.replace("/")}>
        <Text style={{ color: colors.primary, fontWeight: "700" }}>‹ Hoved</Text>
      </Pressable>
      {role === "customer" && typeof title === "string" && typeof body === "string" && <View style={{
        padding: 16, gap: 10, borderWidth: 1, borderRadius: 14, borderColor: colors.border, backgroundColor: colors.surface,
      }}>
        <Text style={{ color: colors.text, fontWeight: "800", fontSize: 23 }}>{title.slice(0, PUSH_TITLE_LIMIT)}</Text>
        <Text style={{ color: colors.text, lineHeight: 23 }}>{body.slice(0, PUSH_BODY_LIMIT)}</Text>
      </View>}
    </ScrollView>
  </SafeAreaView>;
}
