import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner:true, shouldShowList:true, shouldPlaySound:true, shouldSetBadge:false }) });
let currentToken: string | null = null;
export async function registerOrderPush(uid: string) {
  if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("default", { name:"KjørNesodden", importance:Notifications.AndroidImportance.HIGH });
  const permissions = await Notifications.getPermissionsAsync();
  const status = permissions.granted ? permissions : await Notifications.requestPermissionsAsync();
  if (!status.granted) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error("EAS-prosjektet er ikke konfigurert.");
  const token = (await Notifications.getExpoPushTokenAsync({projectId})).data;
  if (auth.currentUser?.uid !== uid) return;
  await setDoc(doc(db,"users",uid,"pushTokens",token),{token,updatedAt:serverTimestamp()}); currentToken = token;
}
export async function unregisterOrderPush() {
  const uid = auth.currentUser?.uid; const token = currentToken;
  if (uid && token) await deleteDoc(doc(db,"users",uid,"pushTokens",token));
  currentToken = null;
}
export function listenForOrderPush(open: (id: string) => void, openNotice: (title: string, body: string) => void) {
  let handledId: string | undefined;
  const handle = (response: Notifications.NotificationResponse | null) => {
    const request = response?.notification.request;
    if (!request || request.identifier === handledId) return;
    const { data, title, body } = request.content;
    if (typeof data?.orderId === "string") {
      open(data.orderId);
    } else if (data?.kind === "customer-broadcast" && title && body) {
      openNotice(title, body);
    } else {
      return;
    }
    handledId = request.identifier;
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {});
  return () => subscription.remove();
}
